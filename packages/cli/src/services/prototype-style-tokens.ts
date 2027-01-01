// Recursive ts.Node AST walking extracted from the legacy CLI so source-token
// collection is shared by both user commands and generated preset manifests.
import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import {
  conditionalLeafCount,
  enclosingFunction,
  findDeclaringScope,
  functionScope,
  hasFunctionBody,
  isConditionallyReached,
  isConstList,
  isDeferredWrite,
  isLoopStatement,
  isVarList,
  memberName,
  memberOwner,
  nodeWithin,
  outerTransparent,
  unwrap as unwrapTransparent,
  visibleEdges,
} from './ast-utils.js';
import {
  canCaptureWhenStateArgument,
  canPruneClosedWhenCondition,
  closedWhenStatePresence,
} from './closed-when-state-presence.js';
import { createFiniteRowLifetimeProof } from './finite-row-lifetime.js';
import { constantModuleHasUnmodeledEffects } from './constant-module-effects.js';
import {
  canKeepOmittedParameter,
  createClosedRuleIterationScalarProof,
  closedRuleScalarValue,
  omittedParameterConditionOutcome,
  type ClosedRuleScalar,
} from './closed-rule-helpers.js';

import { canonicalizeLoweredVariants } from '../generated/lowered-variant-order.js';
import {
  createHookSourceSummaryContext,
  projectStandardRuntimeRootStyleTokens,
  createSourceGraphVersionTracker,
  hookSourceCallMutation,
  mutateSourceGraph,
  sourceMembersOneProducer,
  sourceMembersProven,
  type HookSourceCallMutation,
  type HookSourceState,
  type HookSourceSummaryContext,
  type HookSourceValue,
  type SourceGraphVersionTracker,
} from './hook-source-summary.js';

export interface ProtoShadowStyleTokenUsage {
  tokens: string[];
  rootTokens: string[];
  templateTokens: string[];
}

export interface RootStyleTokenOccurrence {
  readonly token: string;
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly context: 'rule' | 'setup';
}

interface StyleHandleUsage {
  tokens: Set<string>;
  declarationSeen: boolean;
  targeted: boolean;
  unclassified: boolean;
}

interface WalkInventory {
  occurrences: RootStyleTokenOccurrence[];
  sourceRoot: string;
  sourcePath: string;
  templateTokens?: Set<string>;
  nonTemplateTokens?: Set<string>;
  unclassifiedTokens?: Set<string>;
  styleHandleUsage?: Map<string, StyleHandleUsage>;
  decorationHelperUses?: DecorationHelperUses;
}

type SemanticEntry = string | string[];
type SemanticMap = Map<string, SemanticEntry>;
type ExposureMap = Map<ts.Node, Map<string, ts.Expression>>;

type TokenStringGraph = { kind: 'string'; values: string[] };
type TokenFragmentsGraph = { kind: 'fragments'; paths: Array<Array<string | null>> };
type TokenNoopGraph = { kind: 'noop' };
type TokenUnknownGraph = { kind: 'unknown' };
type TokenObjectGraph = {
  kind: 'object';
  members: Map<string, TokenGraph>;
  complete: boolean;
  unknownMember?: TokenGraph;
};
type TokenArrayGraph = {
  kind: 'array';
  members: Map<string, TokenGraph>;
  complete: boolean;
  unknownMember?: TokenGraph;
};
type TokenContainerGraph = TokenObjectGraph | TokenArrayGraph;
type TokenUnionGraph = { kind: 'union'; items: TokenGraph[] };
type TokenGraph =
  | TokenStringGraph
  | TokenFragmentsGraph
  | TokenNoopGraph
  | TokenUnknownGraph
  | TokenContainerGraph
  | TokenUnionGraph;

function isTokenContainerGraph(graph: TokenGraph | undefined): graph is TokenContainerGraph {
  return graph?.kind === 'object' || graph?.kind === 'array';
}

function isDeclarationName(node: ts.Node): boolean {
  const parent = node.parent;
  return !!parent && 'name' in parent && (parent as ts.NamedDeclaration).name === node;
}

interface SourceFunctionBinding {
  node: ts.FunctionLikeDeclaration;
  scope: CollectorScope;
  exposures: ExposureMap;
}

interface SourceFunctionRegion {
  node: ts.Node;
  names: Set<string>;
  writes: Set<string>;
  style: boolean;
}

interface PrivateFunctionInventory {
  onlyReference: Map<string, ts.Identifier | null>;
  dynamicScope: boolean;
}

interface ValueBinding {
  strings: string[];
  single: string | null;
  map: Map<string, string[]> | null;
  semanticMap: SemanticMap | null;
  semantic: string | null;
  elements?: string[];
  alternatives?: string[];
  unknownAlternative?: boolean;
  opaque?: boolean;
  kind?:
    | 'sourceFunction'
    | 'absent'
    | 'localState'
    | 'handle'
    | 'handleBag'
    | 'hookResult'
    | 'callable'
    | 'tokenImport';
  importedBinding?: boolean;
  defaultImport?: boolean;
  importSpecifier?: string;
  bindingNode?: ts.Node;
  sourceFunction?: SourceFunctionBinding | null;
  sourceValue?: HookSourceValue;
  sourceValues?: HookSourceValue[];
  sourceState?: HookSourceState;
  containers?: ValueBinding[];
  tokenGraph?: TokenGraph;
  stateName?: string | typeof UNKNOWN_STATE_NAME;
  iterationRow?: ts.Expression;
  closedRuleScalar?: ClosedRuleScalar;
  whenStateSources?: readonly HookSourceValue[];
  compoundRowInventory?: boolean;
  styleHandleOrigin?: string;
  styleMemberDeclaration?: ts.PropertyAssignment | ts.ShorthandPropertyAssignment;
  styleMembers?: Map<string, ValueBinding>;
  styleTuple?: ValueBinding[];
  decorationTargetDeclaration?: ts.VariableDeclaration;
}

type ModuleBindingMap = Map<string, ValueBinding>;
type ModuleBindingCache = Map<string, ModuleBindingMap>;
type FiniteRowLifetimeProof = ReturnType<typeof createFiniteRowLifetimeProof>;
type IterationScalarProof = ReturnType<typeof createClosedRuleIterationScalarProof>;

interface DecorationHelperUses {
  files: readonly ts.SourceFile[];
  byHelper: WeakMap<ts.FunctionLikeDeclaration, ts.Node[]>;
  // A namespace escape can expose any exported helper, regardless of origin.
  imports: WeakMap<ts.SourceFile, Map<string | null, ts.Node[]>>;
}

interface CollectorScope {
  parent: CollectorScope | null;
  bindings: Map<string, ValueBinding>;
  node: ts.Node | null;
  sourceSummary: HookSourceSummaryContext | null;
  iterationScalar: IterationScalarProof;
  finiteRowsStayClosed: FiniteRowLifetimeProof | undefined;
  tokenRowArgumentOrigins: Map<ts.ParameterDeclaration, ts.Expression>;
  decorationHelperUses: DecorationHelperUses | undefined;
  functionSummary: HookSourceSummaryContext | null;
  activeSourceFunctions: Set<ts.FunctionLikeDeclaration>;
  sourceExposures: WeakMap<ts.SourceFile, ExposureMap>;
  tokenGraphClones: Map<TokenGraph, TokenGraph>;
  tokenGraphScopes: Map<CollectorScope, CollectorScope>;
  versions: SourceGraphVersionTracker;
  definitelyReachedLogicalAssignments: WeakSet<ts.Node>;
  tokenGraphTemplate?: boolean;
  borrowedSourceFunctionRegion?: ts.Node;
  expressionSnapshots?: Map<ts.Node, ValueBinding>;
}

interface CapturedCallArgument {
  argument: ts.Expression;
  whenStateSources: readonly HookSourceValue[] | undefined;
  binding: ValueBinding | undefined;
  scalar: ClosedRuleScalar | null;
  values: HookSourceValue[];
  tokenGraph: TokenGraph | undefined;
  source: HookSourceValue | undefined;
}

interface SourceSummaryResult {
  resolved: { matched: boolean; value: HookSourceValue };
  resolvedValues?: HookSourceValue[];
  semanticMap: SemanticMap | null;
}

interface DefinitiveLocalMemberWrite {
  sourceValue: HookSourceValue | undefined;
  entry: SemanticEntry | undefined;
}

type DecorationTargetOrigin =
  | { owner: ts.FunctionLikeDeclaration; definition: string; parameter?: undefined }
  | { owner: ts.SignatureDeclaration; parameter: ts.ParameterDeclaration; definition?: undefined };

export async function collectProtoStyleTokens(root: string): Promise<string[]> {
  return collectProtoStyleTokensFromFiles(await collectSourceFiles(root));
}

async function collectSourceTokens(
  source: ts.SourceFile,
  summary: HookSourceSummaryContext,
  moduleCache: ModuleBindingCache,
  tokens: Set<string>,
  inventory?: WalkInventory
): Promise<void> {
  const scope = createScope(null, null, summary);
  scope.decorationHelperUses = inventory?.decorationHelperUses;
  await applyImportBindings(source.fileName, source, scope, moduleCache, []);
  summary.withSynchronousStyleWalk(() =>
    walk(source, scope, tokens, collectExposures(source), inventory)
  );
}

/** Explicit source graph entry for package preset generation; never executes prototype code. */
export async function collectProtoStyleTokensFromFiles(
  files: readonly string[]
): Promise<string[]> {
  const tokens = new Set<string>();
  const moduleCache: ModuleBindingCache = new Map();
  const sourceSummary = createHookSourceSummaryContext();

  for (const file of files) {
    const sourceFile = await parseSourceFile(file);
    sourceSummary.registerSource(sourceFile);
    await collectSourceTokens(sourceFile, sourceSummary, moduleCache, tokens);
    const projected = await collectStandardRuntimeRootTokens(sourceFile);
    for (const token of projected) tokens.add(token);
  }

  return Array.from(tokens).sort();
}

/** A separate standard-instance CSS inventory, never a source-readiness proof.
 * No module bindings, mutable graph versions or captured source values return
 * to the ordinary collector; only the final immutable string tokens are used.
 */
async function collectStandardRuntimeRootTokens(
  sourceFile: ts.SourceFile
): Promise<readonly string[]> {
  const projection = await projectStandardRuntimeRootStyleTokens(
    sourceFile,
    async ({ source, summary }) => {
      const ruleTokens = new Set<string>();
      // Preserve target identity: the ordinary pass already contains literal
      // tokens, including Template-only uses. This scenario adds only the
      // Rule variants collected through the existing Root inventory channel.
      await collectSourceTokens(source, summary, new Map(), new Set(), {
        occurrences: [],
        sourceRoot: path.dirname(source.fileName),
        sourcePath: path.basename(source.fileName),
        nonTemplateTokens: ruleTokens,
      });
      return [...ruleTokens];
    }
  );
  return projection?.tokens ?? [];
}

/** Only proven Template uses bypass Root recipes. Unclassified tw() calls,
 * shared Root uses and lowered Rule tokens remain conservatively Root-bound. */
export async function collectProtoShadowStyleTokenUsage(
  root: string
): Promise<ProtoShadowStyleTokenUsage> {
  const tokens = new Set<string>();
  const templateTokens = new Set<string>();
  const nonTemplateTokens = new Set<string>();
  const unclassifiedTokens = new Set<string>();
  const styleHandleUsage = new Map<string, StyleHandleUsage>();
  const occurrences: RootStyleTokenOccurrence[] = [];
  const moduleCache: ModuleBindingCache = new Map();
  const sourceSummary = createHookSourceSummaryContext();
  const sourceFiles: ts.SourceFile[] = [];
  for (const file of await collectSourceFiles(root)) {
    const source = await parseSourceFile(file);
    sourceSummary.registerSource(source);
    sourceFiles.push(source);
  }
  const dynamicHandleOrigins = new Set(
    sourceFiles.flatMap((source) =>
      sourceSummary.dynamicImportVariableInitializers(source).map(styleHandleOrigin)
    )
  );
  const decorationHelperUses: DecorationHelperUses = {
    files: sourceFiles,
    byHelper: new WeakMap(),
    imports: new WeakMap(),
  };
  for (const sourceFile of sourceFiles) {
    await collectSourceTokens(sourceFile, sourceSummary, moduleCache, tokens, {
      occurrences,
      sourceRoot: root,
      sourcePath: path.relative(root, sourceFile.fileName).split(path.sep).join('/'),
      templateTokens,
      nonTemplateTokens,
      unclassifiedTokens,
      styleHandleUsage,
      decorationHelperUses,
    });
    const projected = await collectStandardRuntimeRootTokens(sourceFile);
    for (const token of projected) {
      tokens.add(token);
      // A Root Rule use remains a Root use when the same string already has
      // a Template use. Merge these target sets, never their string difference.
      nonTemplateTokens.add(token);
    }
  }
  // Reuse Root occurrence provenance; a token used on both targets needs both
  // outputs and must still pass the complete Root recipe preflight.
  for (const { token } of occurrences) nonTemplateTokens.add(token);
  for (const token of unclassifiedTokens) templateTokens.add(token);
  for (const [
    origin,
    { tokens: held, declarationSeen, targeted, unclassified },
  ] of styleHandleUsage) {
    for (const token of held) {
      templateTokens.add(token);
      if (!declarationSeen || !targeted || unclassified || dynamicHandleOrigins.has(origin))
        nonTemplateTokens.add(token);
    }
  }
  return {
    tokens: Array.from(tokens).sort(),
    rootTokens: Array.from(tokens)
      .filter((token) => !templateTokens.has(token) || nonTemplateTokens.has(token))
      .sort(),
    templateTokens: Array.from(templateTokens).sort(),
  };
}

/**
 * Collect only author-side tokens that flow through Root feedback.style.use.
 *
 * Unlike collectProtoStyleTokens(), this inventory deliberately excludes
 * Template-node style and Web selector variants generated from Rule
 * conditions. It is an analysis surface for Root application-role work, not a
 * replacement for the complete physical CSS closure collector.
 */
export async function collectProtoRootStyleTokens(root: string): Promise<string[]> {
  const occurrences = await collectProtoRootStyleTokenOccurrences(root);
  return Array.from(new Set(occurrences.map((occurrence) => occurrence.token))).sort();
}

/**
 * Retain the call-site provenance needed to assess ambiguous Root token roles.
 * Paths are relative to the supplied root and positions are one-based.
 */
export async function collectProtoRootStyleTokenOccurrences(
  root: string
): Promise<RootStyleTokenOccurrence[]> {
  const files = await collectSourceFiles(root);
  const occurrences: RootStyleTokenOccurrence[] = [];
  const moduleCache: ModuleBindingCache = new Map();
  const sourceSummary = createHookSourceSummaryContext();

  for (const file of files) {
    const sourceFile = await parseSourceFile(file);
    sourceSummary.registerSource(sourceFile);
    await collectSourceTokens(sourceFile, sourceSummary, moduleCache, new Set(), {
      occurrences,
      sourceRoot: root,
      sourcePath: path.relative(root, file).split(path.sep).join('/'),
    });
  }

  return occurrences.sort(
    (left, right) =>
      left.path.localeCompare(right.path) ||
      left.line - right.line ||
      left.column - right.column ||
      left.token.localeCompare(right.token)
  );
}

async function parseSourceFile(file: string): Promise<ts.SourceFile> {
  const sourceText = await fs.readFile(file, 'utf8');
  return ts.createSourceFile(
    file,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForFile(file)
  );
}

// Named imports from relative modules (e.g. a local style.ts holding shared
// token constants) are resolved so cross-file token constants stay visible
// to tw(...) calls and rule intent extraction.
async function applyImportBindings(
  file: string,
  sourceFile: ts.SourceFile,
  scope: CollectorScope,
  moduleCache: ModuleBindingCache,
  stack: readonly string[]
): Promise<void> {
  for (const stmt of sourceFile.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    const specifier = stmt.moduleSpecifier;
    if (!ts.isStringLiteralLike(specifier)) continue;
    const clause = stmt.importClause;
    if (!clause || clause.isTypeOnly) continue;
    const summary = scope.sourceSummary ?? scope.functionSummary;
    const resolved = await resolveTokenImport(file, sourceFile, specifier.text, summary);
    if (!resolved || stack.includes(resolved)) continue;
    const bindings = await loadModuleBindings(resolved, moduleCache, stack, summary);
    // A default import binds the module's default export, so the local name
    // stands for whatever that export holds. Bind it as an import: the
    // built-in hook table is a spelling fallback, and a default import that
    // is not a proven authored producer must never reach it.
    if (clause.name) {
      scope.bindings.set(clause.name.text, {
        ...(bindings.get('default') ?? emptyValue()),
        importedBinding: true,
        defaultImport: true,
        importSpecifier: specifier.text,
      });
    }
    if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
      if (scope.decorationHelperUses)
        scope.bindings.set(clause.namedBindings.name.text, {
          ...emptyValue(),
          importedBinding: true,
          styleMembers: bindings,
        });
      continue;
    }
    if (!clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) continue;
    for (const element of clause.namedBindings.elements) {
      if (element.isTypeOnly) continue;
      const importedName = (element.propertyName ?? element.name).text;
      const value = bindings.get(importedName);
      if (value)
        scope.bindings.set(element.name.text, {
          ...value,
          tokenGraph: scope.tokenGraphTemplate
            ? value.tokenGraph
            : cloneTokenGraph(value.tokenGraph, scope.tokenGraphClones),
          importedBinding: true,
        });
    }
  }
}

function resolveTokenImport(
  file: string,
  source: ts.SourceFile,
  specifier: string,
  summary: HookSourceSummaryContext | null
): Promise<string | null> | string | null | undefined {
  return specifier.startsWith('.')
    ? resolveModuleFile(path.dirname(file), specifier)
    : summary?.resolveRegisteredSourceImport(source, specifier);
}

async function resolveModuleFile(dir: string, specifier: string): Promise<string | null> {
  const base = path.resolve(dir, specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    path.join(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) return candidate;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

async function loadModuleBindings(
  file: string,
  moduleCache: ModuleBindingCache,
  stack: readonly string[],
  sourceSummary: HookSourceSummaryContext | null
): Promise<ModuleBindingMap> {
  const cached = moduleCache.get(file);
  if (cached) return cached;
  // Insert before recursing so circular imports terminate.
  const bindings: ModuleBindingMap = new Map();
  moduleCache.set(file, bindings);
  const sourceFile = await parseSourceFile(file);
  const scope = createScope();
  // Constants retain the existing token-only loader boundary. Function
  // declarations use the shared source resolver only to prove their identity.
  scope.functionSummary = sourceSummary;
  // Cached modules keep one immutable token graph identity across re-exports;
  // each collecting entry forks that complete graph at its import boundary.
  scope.tokenGraphTemplate = true;
  await applyImportBindings(file, sourceFile, scope, moduleCache, [...stack, file]);
  predeclareBindings(sourceFile, scope);
  for (const stmt of sourceFile.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      // An imported module holds token constants, not this component's states.
      registerDeclaration(decl, scope, undefined);
    }
  }
  const hasUnmodeledEffects = constantModuleHasUnmodeledEffects(sourceFile);
  for (const [name, value] of scope.bindings) {
    if (
      value.sourceFunction &&
      value.bindingNode &&
      ts.isVariableDeclaration(value.bindingNode) &&
      !value.importedBinding
    ) {
      const resolved = sourceSummary?.resolveSourceFunction(value.bindingNode.name, sourceFile);
      if (resolved !== value.sourceFunction.node) value.sourceFunction = null;
    }
    if (hasUnmodeledEffects && value.tokenGraph) {
      taintTokenGraph(value.tokenGraph);
      bindings.set(
        name,
        withTokenGraph(value, tokenUnion([value.tokenGraph, { kind: 'unknown' }]))
      );
    } else bindings.set(name, value);
  }
  for (const stmt of sourceFile.statements) {
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      const value = resolveBinding(stmt.expression, scope);
      if (value.sourceFunction) bindings.set('default', value);
      continue;
    }
    if (
      ts.isFunctionDeclaration(stmt) &&
      stmt.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword)
    ) {
      bindings.set('default', sourceFunctionValue(stmt, scope, stmt.name ?? stmt));
      continue;
    }
    if (
      !ts.isExportDeclaration(stmt) ||
      stmt.isTypeOnly ||
      !stmt.exportClause ||
      !ts.isNamedExports(stmt.exportClause)
    )
      continue;
    let exported = bindings;
    if (stmt.moduleSpecifier) {
      if (!ts.isStringLiteralLike(stmt.moduleSpecifier)) continue;
      const resolved = await resolveTokenImport(
        file,
        sourceFile,
        stmt.moduleSpecifier.text,
        sourceSummary
      );
      if (!resolved || [...stack, file].includes(resolved)) continue;
      exported = await loadModuleBindings(resolved, moduleCache, [...stack, file], sourceSummary);
    }
    for (const element of stmt.exportClause.elements) {
      if (element.isTypeOnly) continue;
      const value = exported.get((element.propertyName ?? element.name).text);
      if (value) bindings.set(element.name.text, value);
    }
  }
  return bindings;
}

function createScope(
  parent: CollectorScope | null = null,
  node: ts.Node | null = null,
  sourceSummary: HookSourceSummaryContext | null = parent?.sourceSummary ?? null
): CollectorScope {
  return {
    parent,
    bindings: new Map(),
    node,
    sourceSummary,
    iterationScalar: parent?.iterationScalar ?? createClosedRuleIterationScalarProof(),
    finiteRowsStayClosed: parent?.finiteRowsStayClosed,
    tokenRowArgumentOrigins: parent?.tokenRowArgumentOrigins ?? new Map(),
    decorationHelperUses: parent?.decorationHelperUses,
    functionSummary: parent?.functionSummary ?? sourceSummary,
    activeSourceFunctions: parent?.activeSourceFunctions ?? new Set(),
    sourceExposures: parent?.sourceExposures ?? new WeakMap(),
    tokenGraphClones: parent?.tokenGraphClones ?? new Map(),
    tokenGraphScopes: parent?.tokenGraphScopes ?? new Map(),
    // The versions of the containers this scope's owner holds. A scope chain
    // shares one tracker, so a helper inside an owner shares its owner's
    // containers, while a separate owner starts with its own.
    versions: parent?.versions ?? createSourceGraphVersionTracker(),
    definitelyReachedLogicalAssignments:
      parent?.definitelyReachedLogicalAssignments ?? new WeakSet(),
  };
}

/** Every semantic a binding may stand for, the declared one first. */
function bindingSemantics(binding: ValueBinding | null | undefined): string[] {
  if (!binding || binding.unknownAlternative) return [];
  return [binding.semantic, ...(binding.alternatives ?? [])].filter((entry): entry is string =>
    Boolean(entry)
  );
}

function bindingHasStatePath(binding: ValueBinding | null | undefined): boolean {
  if (!binding || binding.unknownAlternative) return false;
  if (bindingSemantics(binding).length > 0) return true;
  if (
    binding.kind === 'localState' ||
    binding.kind === 'handle' ||
    binding.kind === 'handleBag' ||
    binding.kind === 'hookResult' ||
    binding.kind === 'callable'
  )
    return true;
  if (binding.semanticMap?.size || binding.containers?.length) return true;
  const sourceValues = sourceValueCandidates(binding);
  return sourceValues.length > 0 && sourceValues.some((value) => value.kind !== 'unknown');
}

/** A member entry holds one semantic, or several once a write may be skipped. */
function memberSemantics(entry: SemanticEntry | null | undefined): string[] {
  if (!entry) return [];
  return Array.isArray(entry) ? entry.filter(Boolean) : [entry];
}

// Semantic-only local writes have no source-state node. Keep their proof
// attached to the exact member-map entry and source snapshot it superseded;
// a later graph replacement or member write cannot reuse that proof.
const definitiveLocalMemberWrites = new WeakMap<
  SemanticMap,
  Map<string, DefinitiveLocalMemberWrite>
>();

// Token graphs already carry the identity of ordinary local containers. They
// never prove a State: this association only withdraws a semantic map that
// another path already proved when that exact container can be overwritten.
const localContainerSemanticMaps = new WeakMap<TokenGraph, Set<SemanticMap>>();

function rememberLocalContainerSemantics(
  value: ValueBinding | null | undefined,
  graph: TokenGraph | undefined = value?.tokenGraph
): void {
  if (
    !value?.semanticMap ||
    sourceValueCandidates(value).length > 0 ||
    (graph?.kind !== 'object' && graph?.kind !== 'array' && graph?.kind !== 'union')
  )
    return;
  let maps = localContainerSemanticMaps.get(graph);
  if (!maps) {
    maps = new Set();
    localContainerSemanticMaps.set(graph, maps);
  }
  maps.add(value.semanticMap);
}

function withdrawLocalContainerSemantics(
  graph: TokenGraph | undefined,
  recursive: boolean,
  keys: Iterable<string> | null = null,
  seen = new Set<TokenGraph>()
): void {
  if (!graph || seen.has(graph)) return;
  seen.add(graph);
  for (const map of localContainerSemanticMaps.get(graph) ?? []) {
    const proofs = definitiveLocalMemberWrites.get(map);
    if (keys === null) {
      map.clear();
      proofs?.clear();
    } else {
      for (const key of keys) {
        map.delete(key);
        proofs?.delete(key);
      }
    }
  }
  // A union is a choice of receiver identities even for an outer-only copy.
  if (graph.kind === 'union') {
    for (const item of graph.items) withdrawLocalContainerSemantics(item, recursive, keys, seen);
  }
  if (recursive && isTokenContainerGraph(graph)) {
    for (const child of graph.members.values())
      withdrawLocalContainerSemantics(child, true, null, seen);
    withdrawLocalContainerSemantics(graph.unknownMember, true, null, seen);
  }
}

function freshLocalMemberSemantics(node: ts.Node, scope: CollectorScope): string[] {
  const owner = memberOwner(node);
  const key = memberName(node);
  if (!owner || key === null) return [];
  const binding = resolveExpression(owner, scope);
  const proof = binding.semanticMap
    ? definitiveLocalMemberWrites.get(binding.semanticMap)?.get(key)
    : undefined;
  if (
    !proof ||
    proof.sourceValue !== binding.sourceValue ||
    proof.entry !== binding.semanticMap?.get(key)
  )
    return [];
  return memberSemantics(proof.entry);
}

/** The member entry a `x.name` or `x['name']` read names, if the owner has one. */
function readMemberSemantics(node: ts.Node, scope: CollectorScope): string[] {
  const owner = memberOwner(node);
  const name = memberName(node);
  if (!owner || name === null) return [];
  const resolved = resolveExpression(owner, scope);
  if (resolved.unknownAlternative) return [];
  // A name that may be either of two objects answers for both, and a container
  // that replaced another conditionally still answers for what it replaced.
  const values = resolved.containers ?? [resolved];
  const r = [...new Set(values.flatMap((value) => memberSemantics(value.semanticMap?.get(name))))];
  return r;
}

/**
 * The outermost scope holding this exact container value. An alias and the
 * container are one object, so the object's lifetime — not the alias's
 * declaration — decides whether a write through it has run.
 */
function scopeOwningValue(
  value: Partial<Pick<ValueBinding, 'tokenGraph' | 'semanticMap' | 'sourceValue' | 'sourceValues'>>,
  scope: CollectorScope
): CollectorScope | null {
  let owning: CollectorScope | null = null;
  const sources = sourceValueCandidates(value);
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    for (const held of current.bindings.values()) {
      if (
        held === value ||
        (value.tokenGraph && containsTokenGraph(held.tokenGraph, value.tokenGraph)) ||
        (value.semanticMap != null && held.semanticMap === value.semanticMap) ||
        sources.some((target) =>
          sourceValueCandidates(held).some((source) => containsSourceReference(source, target))
        )
      ) {
        owning = current;
        break;
      }
    }
  }
  return owning;
}

function shadowBindingPattern(scope: CollectorScope, name: ts.BindingName): void {
  if (ts.isIdentifier(name)) {
    scope.bindings.set(name.text, { ...emptyValue(), opaque: true });
    return;
  }
  for (const element of name.elements) {
    if (ts.isBindingElement(element)) shadowBindingPattern(scope, element.name);
  }
}

function sourceFunctionValue(
  node: ts.FunctionLikeDeclaration,
  scope: CollectorScope,
  reference: ts.Node = node
): ValueBinding {
  const summary = scope.sourceSummary ?? scope.functionSummary;
  const resolved = summary?.resolveSourceFunction(reference, reference.getSourceFile());
  if (resolved !== node) return { ...emptyValue(), opaque: true };
  const source = node.getSourceFile();
  let exposures = scope.sourceExposures.get(source);
  if (!exposures) {
    exposures = collectExposures(source);
    scope.sourceExposures.set(source, exposures);
  }
  return {
    ...emptyValue(),
    kind: 'sourceFunction',
    sourceFunction: { node, scope, exposures },
  };
}

function predeclareBindings(
  node: ts.SourceFile | ts.Block | ts.ModuleBlock,
  scope: CollectorScope
): void {
  for (const statement of node.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      scope.bindings.set(
        statement.name.text,
        sourceFunctionValue(statement, scope, statement.name)
      );
    } else if (ts.isVariableStatement(statement) && !isVarList(statement.declarationList)) {
      for (const declaration of statement.declarationList.declarations)
        shadowBindingPattern(scope, declaration.name);
    }
  }
}

/** Function identities enter the collector through declarations and literals;
 * aliases retain them in their lexical binding. Other callees need only the
 * existing receiver/argument mutation analysis, not full source resolution. */
function sourceFunctionForCall(
  node: ts.CallExpression,
  scope: CollectorScope
): SourceFunctionBinding | null {
  const target = unwrapTransparent(node.expression);
  const callee = ts.isIdentifier(target)
    ? lookup(target.text, scope)
    : ts.isArrowFunction(target) || ts.isFunctionExpression(target)
      ? sourceFunctionValue(target, scope)
      : null;
  const helper = callee?.sourceFunction;
  if (
    !helper ||
    callee.unknownAlternative ||
    scope.activeSourceFunctions.has(helper.node) ||
    node.arguments.some(ts.isSpreadElement)
  )
    return null;
  return helper;
}

const sourceFunctionRegions = new WeakMap<ts.Node, SourceFunctionRegion>();
const privateFunctionReferences = new WeakMap<ts.SourceFile, PrivateFunctionInventory>();

/**
 * The inventory walk still visits unused bodies. A private declaration with
 * no possible lexical reference cannot execute its captured-container call.
 * Count every same-spelled identifier, including shadows and property names:
 * this may refuse a harmless body, but cannot mistake another reference for
 * the declaration. Dynamic lexical access and script globals have no proof.
 */
function isUnreferencedPrivateFunction(fn: ts.FunctionDeclaration): boolean {
  if (
    !ts.isFunctionDeclaration(fn) ||
    !fn.name ||
    !fn.body ||
    fn.modifiers?.some((modifier) =>
      [
        ts.SyntaxKind.ExportKeyword,
        ts.SyntaxKind.DefaultKeyword,
        ts.SyntaxKind.DeclareKeyword,
      ].includes(modifier.kind)
    )
  )
    return false;
  const source = fn.getSourceFile();
  if (!ts.isExternalModule(source) && !ts.findAncestor(fn.parent, ts.isFunctionLike)) return false;
  let inventory = privateFunctionReferences.get(source);
  if (!inventory) {
    inventory = { onlyReference: new Map(), dynamicScope: false };
    const visit = (node: ts.Node): void => {
      if (ts.isWithStatement(node)) inventory!.dynamicScope = true;
      if (ts.isIdentifier(node)) {
        if (node.text === 'eval') inventory!.dynamicScope = true;
        inventory!.onlyReference.set(
          node.text,
          inventory!.onlyReference.has(node.text) ? null : node
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    privateFunctionReferences.set(source, inventory);
  }
  return !inventory.dynamicScope && inventory.onlyReference.get(fn.name.text) === fn.name;
}

function insideUnreferencedPrivateFunction(node: ts.Node, scope: CollectorScope): boolean {
  for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
    if (
      ts.isFunctionDeclaration(parent) &&
      !scope.activeSourceFunctions.has(parent) &&
      isUnreferencedPrivateFunction(parent)
    )
      return true;
  }
  return false;
}

function collectWrittenIdentifierNames(node: ts.Node | undefined, target: Set<string>): void {
  if (!node) return;
  if (ts.isIdentifier(node)) {
    target.add(node.text);
    return;
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    collectWrittenIdentifierNames(node.expression, target);
    return;
  }
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node)
  ) {
    collectWrittenIdentifierNames(node.expression, target);
    return;
  }
  if (ts.isArrayLiteralExpression(node) || ts.isArrayBindingPattern(node)) {
    for (const element of node.elements) collectWrittenIdentifierNames(element, target);
    return;
  }
  if (ts.isObjectLiteralExpression(node)) {
    for (const prop of node.properties) {
      if (ts.isShorthandPropertyAssignment(prop)) target.add(prop.name.text);
      else if (ts.isPropertyAssignment(prop))
        collectWrittenIdentifierNames(prop.initializer, target);
      else if (ts.isSpreadAssignment(prop)) collectWrittenIdentifierNames(prop.expression, target);
    }
    return;
  }
  if (ts.isSpreadElement(node)) {
    collectWrittenIdentifierNames(node.expression, target);
  } else if (ts.isBindingElement(node)) {
    collectWrittenIdentifierNames(node.name, target);
  }
}

/** Cache syntax, never a closure's values or a call's source-graph proof. */
function sourceFunctionRegion(node: ts.Node): SourceFunctionRegion {
  let region = node;
  for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent)) region = parent;
  }
  let result = sourceFunctionRegions.get(region);
  if (result) return result;
  result = { node: region, names: new Set(), writes: new Set(), style: false };
  const visit = (current: ts.Node): void => {
    if (ts.isIdentifier(current)) result!.names.add(current.text);
    if (
      ts.isBinaryExpression(current) &&
      current.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      current.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      collectWrittenIdentifierNames(current.left, result!.writes);
    } else if (
      (ts.isPrefixUnaryExpression(current) || ts.isPostfixUnaryExpression(current)) &&
      (current.operator === ts.SyntaxKind.PlusPlusToken ||
        current.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      collectWrittenIdentifierNames(current.operand, result!.writes);
    } else if (ts.isDeleteExpression(current)) {
      collectWrittenIdentifierNames(current.expression, result!.writes);
    } else if (
      (ts.isForInStatement(current) || ts.isForOfStatement(current)) &&
      !ts.isVariableDeclarationList(current.initializer)
    ) {
      collectWrittenIdentifierNames(current.initializer, result!.writes);
    }
    if (
      ts.isCallExpression(current) &&
      ((ts.isIdentifier(current.expression) && current.expression.text === 'tw') ||
        isPropertyNamed(current.expression, 'rule') ||
        isFeedbackStyleUseCall(current) ||
        isFeedbackStyleTwCall(current))
    )
      result!.style = true;
    ts.forEachChild(current, visit);
  };
  visit(region);
  sourceFunctionRegions.set(region, result);
  return result;
}

function carriesHelperEffects(value: ValueBinding | null | undefined): boolean {
  return Boolean(
    value?.sourceFunction ||
    bindingHasStatePath(value) ||
    value?.tokenGraph?.kind === 'object' ||
    value?.tokenGraph?.kind === 'array' ||
    value?.tokenGraph?.kind === 'union'
  );
}

function isClosedStyleFreeRegion(
  region: SourceFunctionRegion,
  scope: CollectorScope,
  seen: Set<ts.Node>
): boolean {
  if (region.style) return false;
  if (seen.has(region.node)) return true;
  seen.add(region.node);
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    if (current.borrowedSourceFunctionRegion === region.node) return false;
  }
  for (const name of region.names) {
    const owner = findDeclaringScope(scope, name);
    if (!owner) continue;
    const binding = owner.bindings.get(name);
    if (!binding) continue;
    if (!nodeWithin(owner.node, region.node) && binding.sourceFunction?.node !== region.node) {
      if (region.writes.has(name)) return false;
      if (binding.sourceFunction) {
        if (
          !isClosedStyleFreeRegion(
            sourceFunctionRegion(binding.sourceFunction.node),
            binding.sourceFunction.scope,
            seen
          )
        )
          return false;
        continue;
      }
      if (carriesHelperEffects(binding)) return false;
      continue;
    }
    if (binding.sourceFunction && !nodeWithin(binding.sourceFunction.node, region.node)) {
      if (
        !isClosedStyleFreeRegion(
          sourceFunctionRegion(binding.sourceFunction.node),
          binding.sourceFunction.scope,
          seen
        )
      )
        return false;
    }
    // A nested sibling may reach a callback/container borrowed by the outer
    // invocation, even when this particular call has no arguments.
    if (
      binding.bindingNode &&
      ts.isParameter(binding.bindingNode) &&
      binding.bindingNode.parent === region.node &&
      carriesHelperEffects(binding)
    )
      return false;
  }
  return true;
}

/**
 * The lexical walk already visits every body in a closed, style-free region.
 * Replaying its sibling calls enumerates paths through a runtime callback
 * graph without adding a token or an externally visible binding write.
 * A capture, borrowed container or callback prevents that proof. In
 * particular, neither declaration identity nor a previous call can certify
 * the current closure/arguments: inspect their live bindings on every call.
 */
function sourceFunctionNeedsReplay(
  helper: SourceFunctionBinding,
  captured: readonly CapturedCallArgument[],
  callerScope: CollectorScope,
  callNode: ts.CallExpression
): boolean {
  const region = sourceFunctionRegion(helper.node);
  if (region.style) return true;
  const seen = new Set<ts.Node>();
  if (!isClosedStyleFreeRegion(region, helper.scope, seen)) return true;
  if (captured.some((entry) => carriesHelperEffects(entry.binding))) {
    const callerFn = callNode ? enclosingFunction(callNode) : null;
    if (!callerFn || !callerScope) return true;
    const callerRegion = sourceFunctionRegion(callerFn);
    if (!isClosedStyleFreeRegion(callerRegion, callerScope, seen)) return true;
    for (const entry of captured) {
      const fn = entry.binding?.sourceFunction;
      if (fn && !isClosedStyleFreeRegion(sourceFunctionRegion(fn.node), fn.scope, seen))
        return true;
    }
  }
  return false;
}

/** A helper's cached module scope is an immutable template. Its globals must
 * share this entry's import clones, including across sibling helper calls,
 * without carrying a previous entry's writes into the next collection. */
function entryTokenScope(lexical: CollectorScope, caller: CollectorScope): CollectorScope;
function entryTokenScope(
  lexical: CollectorScope | null,
  caller: CollectorScope
): CollectorScope | null;
function entryTokenScope(
  lexical: CollectorScope | null,
  caller: CollectorScope
): CollectorScope | null {
  if (!lexical?.tokenGraphTemplate) return lexical;
  const previous = caller.tokenGraphScopes.get(lexical);
  if (previous) return previous;
  const next: CollectorScope = {
    ...lexical,
    parent: entryTokenScope(lexical.parent, caller),
    bindings: new Map(),
    tokenGraphTemplate: false,
    tokenGraphClones: caller.tokenGraphClones,
    tokenGraphScopes: caller.tokenGraphScopes,
  };
  caller.tokenGraphScopes.set(lexical, next);
  for (const [name, value] of lexical.bindings)
    next.bindings.set(name, {
      ...value,
      tokenGraph: cloneTokenGraph(value.tokenGraph, caller.tokenGraphClones),
    });
  return next;
}

/** Reached helper bodies use their defining scope and this call's arguments.
 * Unresolved calls keep the existing container-withdrawal boundary below. */
function collectSourceFunctionCall(
  node: ts.CallExpression,
  helper: SourceFunctionBinding,
  captured: readonly CapturedCallArgument[],
  scope: CollectorScope,
  tokens: Set<string>,
  rootInventory: WalkInventory | null
): void {
  const resolvedHelper: SourceFunctionBinding = {
    ...helper,
    scope: entryTokenScope(helper.scope, scope),
  };
  if (
    !hasFunctionBody(resolvedHelper.node) ||
    !sourceFunctionNeedsReplay(resolvedHelper, captured, scope, node)
  )
    return;
  const nextScope = createScope(resolvedHelper.scope, resolvedHelper.node, scope.sourceSummary);
  nextScope.decorationHelperUses = scope.decorationHelperUses;
  nextScope.versions = scope.versions;
  nextScope.activeSourceFunctions = scope.activeSourceFunctions;
  // A module template must not replace the caller graph that can mutate its rows.
  nextScope.finiteRowsStayClosed = scope.finiteRowsStayClosed;
  nextScope.tokenRowArgumentOrigins = new Map(scope.tokenRowArgumentOrigins);
  for (const parameter of resolvedHelper.node.parameters)
    nextScope.tokenRowArgumentOrigins.delete(parameter);
  if (captured.some((entry) => carriesHelperEffects(entry.binding)))
    nextScope.borrowedSourceFunctionRegion = sourceFunctionRegion(resolvedHelper.node).node;
  for (const parameter of resolvedHelper.node.parameters)
    shadowBindingPattern(nextScope, parameter.name);
  scope.activeSourceFunctions.add(resolvedHelper.node);
  try {
    for (const [index, parameter] of resolvedHelper.node.parameters.entries()) {
      if (parameter.dotDotDotToken) break;
      const argument = captured[index];
      if (argument && !node.arguments.some(ts.isSpreadElement))
        nextScope.tokenRowArgumentOrigins.set(parameter, argument.argument);
      let value = argument?.binding;
      if (!argument && parameter.initializer) {
        value = resolveBinding(parameter.initializer, nextScope);
        walk(parameter.initializer, nextScope, tokens, resolvedHelper.exposures, rootInventory);
      }
      if (
        !argument &&
        !node.arguments.some(ts.isSpreadElement) &&
        scope.sourceSummary &&
        canKeepOmittedParameter(parameter, scope.sourceSummary)
      )
        value = { ...emptyValue(), kind: 'absent' };
      if (
        value?.kind === 'absent' &&
        (!scope.sourceSummary || !canKeepOmittedParameter(parameter, scope.sourceSummary))
      )
        value = undefined;
      if (!value) continue;
      // Only the scalar captured before argument evaluation belongs to this
      // invocation. Never inherit a convenient first branch's scalar metadata.
      value = {
        ...value,
        closedRuleScalar: argument?.scalar ?? undefined,
        whenStateSources: argument?.whenStateSources,
      };
      const sources = sourceValueCandidates(value);
      const currentSources = [
        ...new Set(
          sources.flatMap((source) =>
            source.kind === 'object' ? scope.versions.versions(source) : [source]
          )
        ),
      ];
      if (currentSources.some((source) => !sources.includes(source))) {
        value = {
          ...value,
          sourceValue: currentSources[0],
          sourceValues: currentSources,
          containers: undefined,
          semanticMap: currentSources.every(hasSourceHookProvenance)
            ? mergeSourceSemantics(currentSources)
            : null,
        };
      }
      // A parameter name or type alone cannot expose an unknown argument as a
      // State. Only an already proven handle can acquire a helper's exposure.
      registerValueBinding(
        parameter.name,
        value,
        nextScope,
        bindingHasStatePath(value) || typeof value.stateName === 'string'
          ? resolvedHelper.exposures
          : undefined,
        parameter
      );
    }
    const inventory = rootInventory
      ? {
          ...rootInventory,
          sourcePath: path
            .relative(rootInventory.sourceRoot, resolvedHelper.node.getSourceFile().fileName)
            .split(path.sep)
            .join('/'),
        }
      : null;
    walk(resolvedHelper.node.body, nextScope, tokens, resolvedHelper.exposures, inventory);
  } finally {
    scope.activeSourceFunctions.delete(resolvedHelper.node);
  }
}

function walk(
  node: ts.Node,
  scope: CollectorScope,
  tokens: Set<string>,
  exposures: ExposureMap,
  rootInventory: WalkInventory | null = null
): void {
  if (ts.isSourceFile(node) && !scope.finiteRowsStayClosed)
    scope.finiteRowsStayClosed = createFiniteRowLifetimeProof(node);
  if (rootInventory?.styleHandleUsage && ts.isIdentifier(node))
    observeStyleHandleReference(node, scope, tokens, rootInventory);
  if (ts.isDeleteExpression(node)) {
    const target = unwrapTransparent(node.expression);
    if (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)) {
      writeTokenMember(
        target,
        undefined,
        scope,
        isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
          isDeferredWrite(node, enclosingFunction(scope.node)),
        true
      );
    }
  }
  if (ts.isIfStatement(node)) {
    const outcome = sourceConditionOutcome(node.expression, scope);
    walk(node.expression, scope, tokens, exposures, rootInventory);
    if (outcome === false) {
      if (node.elseStatement) walk(node.elseStatement, scope, tokens, exposures, rootInventory);
      return;
    }
    if (outcome === true) {
      walk(node.thenStatement, scope, tokens, exposures, rootInventory);
      return;
    }
    walk(node.thenStatement, scope, tokens, exposures, rootInventory);
    if (node.elseStatement) walk(node.elseStatement, scope, tokens, exposures, rootInventory);
    return;
  }

  if (createsScope(node)) {
    const nextScope = createScope(scope, node);
    // An authored setup is its own owner: it holds its own containers of the
    // producers it reads, so it does not share the versions of the owner
    // around it. A helper inside it inherits them.
    if (scope.sourceSummary?.isAuthoredSetup?.(node, node.getSourceFile()))
      nextScope.versions = createSourceGraphVersionTracker();

    if (ts.isForOfStatement(node)) {
      const iterable = unwrapTransparent(node.expression);
      if (ts.isArrayLiteralExpression(iterable)) {
        const snapshots = new Map<ts.Node, ValueBinding>();
        const snapshotScope: CollectorScope = { ...nextScope, expressionSnapshots: snapshots };
        const saveSnapshot = (expression: ts.Expression, binding: ValueBinding): void => {
          // A literal row can copy a shared array's scalar through an alias,
          // destructuring, a template or a helper argument. Keep its actual
          // read origins until this entry's lifetime can certify the snapshot.
          const closed = tokenRowReadDependencies(binding.tokenGraph, true).every(
            (read) =>
              ts.isExpression(read) &&
              Boolean(read.getSourceFile?.()) &&
              Boolean(scope.finiteRowsStayClosed?.(read, scope.tokenRowArgumentOrigins))
          );
          snapshots.set(
            expression,
            closed
              ? binding
              : { ...emptyValue(), unknownAlternative: true, tokenGraph: { kind: 'unknown' } }
          );
        };
        const capture = (expression: ts.Expression): void => {
          const value = unwrapTransparent(expression);
          if (ts.isArrayLiteralExpression(value)) {
            for (const element of value.elements) {
              if (!ts.isOmittedExpression(element)) capture(element);
            }
          } else if (ts.isObjectLiteralExpression(value)) {
            for (const property of value.properties) {
              if (property.name && ts.isComputedPropertyName(property.name))
                capture(property.name.expression);
              if (ts.isPropertyAssignment(property)) capture(property.initializer);
              else if (ts.isShorthandPropertyAssignment(property)) capture(property.name);
              else if (ts.isSpreadAssignment(property)) capture(property.expression);
            }
          } else if (
            ts.isBinaryExpression(value) &&
            value.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ) {
            walk(expression, nextScope, tokens, exposures, rootInventory);
            saveSnapshot(expression, resolveBinding(value.right, snapshotScope));
            return;
          } else {
            const binding = resolveBinding(expression, snapshotScope);
            walk(expression, nextScope, tokens, exposures, rootInventory);
            saveSnapshot(expression, binding);
            return;
          }
          saveSnapshot(expression, resolveBinding(expression, snapshotScope));
        };
        const rowScopes = iterable.elements
          .filter((row): row is ts.Expression => !ts.isOmittedExpression(row))
          .map((row) => {
            capture(row);
            const rowScope = createScope(nextScope, node);
            for (const decl of loopInitializerDeclarations(node)) {
              registerLoopDeclaration(decl, rowScope, exposures, [row], snapshotScope);
            }
            return rowScope;
          });
        for (const rowScope of rowScopes) {
          walk(node.statement, rowScope, tokens, exposures, rootInventory);
        }
        return;
      }
      // A bound/imported finite array is a token inventory, not an evaluated
      // program. Unknown rows remain unknown while known rows still contribute.
      const graph = evaluateTokenGraph(node.expression, scope);
      const closedRows =
        graph?.kind === 'array' && graph.complete && scope.finiteRowsStayClosed?.(node.expression);
      // A write-free inventory can retain its individually known literal rows
      // even when the complete iterable lacks the scanner's const-only proof.
      // Unknown conditional rows stay unknown; writes and escapes still reject
      // this path through the same actual entry lifetime check.
      const closedInventory =
        !closedRows &&
        graph?.kind === 'array' &&
        graph.complete &&
        scope.finiteRowsStayClosed?.(node.expression, scope.tokenRowArgumentOrigins, true);
      // A compound row has a second mutable alias layer. Its known strings
      // are still CSS requirements, but no leaf is a finite semantic value.
      const compoundInventory =
        graph?.kind === 'array' &&
        graph.members.size > 0 &&
        [...graph.members.values()].every((row) => row.kind === 'array' || row.kind === 'object');
      if (graph?.kind === 'array' && (closedRows || closedInventory || compoundInventory)) {
        // Snapshot the inventory extent: an unproved compound loop can delete
        // and reinsert members while its body is inspected. A live Map iterator
        // would revisit those keys forever instead of keeping a bounded walk.
        for (const item of [...graph.members.values()]) {
          const rowScope = createScope(nextScope, node);
          for (const decl of loopInitializerDeclarations(node)) {
            shadowBindingPattern(rowScope, decl.name);
            bindTokenLoopPattern(
              decl.name,
              closedRows || closedInventory ? item : tokenUnion([item, { kind: 'unknown' }]),
              rowScope,
              closedRows || closedInventory ? null : node.expression,
              !closedRows && !closedInventory
            );
          }
          walk(node.statement, rowScope, tokens, exposures, rootInventory);
        }
        return;
      }
    }

    if (ts.isFunctionLike(node)) {
      for (const parameter of node.parameters) shadowBindingPattern(nextScope, parameter.name);
    }
    if (ts.isCatchClause(node) && node.variableDeclaration)
      shadowBindingPattern(nextScope, node.variableDeclaration.name);

    // Registered before the body is walked, the same order the loop runs in.
    for (const decl of loopInitializerDeclarations(node)) {
      registerDeclaration(decl, nextScope, exposures);
    }
    if (ts.isForOfStatement(node)) {
      const iterable = unwrapTransparent(node.expression);
      if (ts.isArrayLiteralExpression(iterable)) {
        for (const decl of loopInitializerDeclarations(node)) {
          registerLoopDeclaration(decl, nextScope, exposures, iterable.elements);
        }
      }
    }

    if (hasStatements(node)) {
      predeclareBindings(node, nextScope);
      // Sequential, so a legal redeclaration still registers each binding for
      // the statements that follow it. Exposures need no ordering because they
      // are collected from the whole source before the walk begins.
      for (const stmt of node.statements) {
        if (ts.isVariableStatement(stmt)) {
          // `var` is one function-scoped binding however deeply it is nested,
          // so a nested redeclaration is the same binding seen from outside.
          const owner = isVarList(stmt.declarationList) ? functionScope(nextScope) : nextScope;
          for (const decl of stmt.declarationList.declarations) {
            registerDeclaration(decl, owner, exposures);
            if (decl.initializer) {
              walk(decl.initializer, nextScope, tokens, exposures, rootInventory);
            }
          }
          continue;
        }
        walk(stmt, nextScope, tokens, exposures, rootInventory);
      }
      return;
    }

    ts.forEachChild(node, (child) => walk(child, nextScope, tokens, exposures, rootInventory));
    return;
  }

  if (ts.isVariableStatement(node)) {
    // A declaration under single-statement control flow — `if (x) var f = …` —
    // is reached here rather than through a statement list, and the runtime
    // executes it just the same.
    const owner = isVarList(node.declarationList) ? functionScope(scope) : scope;
    for (const decl of node.declarationList.declarations) {
      registerDeclaration(decl, owner, exposures);
      if (decl.initializer) walk(decl.initializer, scope, tokens, exposures, rootInventory);
    }
    return;
  }

  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
    node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
    // A cast or a pair of parentheses names the same member, so the write
    // reaches the same container.
    (ts.isPropertyAccessExpression(unwrapTransparent(node.left)) ||
      ts.isElementAccessExpression(unwrapTransparent(node.left)))
  ) {
    // Writing through the container moves the member for every read that
    // follows, so the rule side has to see it the way the exposure does.
    const operator = node.operatorToken.kind;
    const plainAssignment = operator === ts.SyntaxKind.EqualsToken;
    const logicalAssignment =
      operator === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
      operator === ts.SyntaxKind.BarBarEqualsToken ||
      operator === ts.SyntaxKind.QuestionQuestionEqualsToken;
    // Assignment evaluates its receiver/key before its RHS. Preserve those
    // effects for intercepted non-plain writes without widening plain `=`.
    if (!plainAssignment) walk(node.left, scope, tokens, exposures, rootInventory);
    const base = unwrapTransparent(memberOwner(node.left) ?? node.left);
    if (
      plainAssignment &&
      rootInventory?.styleHandleUsage &&
      ts.isIdentifier(base) &&
      findDeclaringScope(scope, base.text)?.bindings.get(base.text)?.styleTuple
    )
      observeStyleHandleReference(base, scope, tokens, rootInventory);
    const member = memberName(node.left);
    const resolvedBefore = resolveExpression(base, scope);
    let knownStateHandle = false;
    if (logicalAssignment && member !== null && !resolvedBefore?.unknownAlternative) {
      const targets = resolvedBefore?.containers ?? (resolvedBefore ? [resolvedBefore] : []);
      // State handles are objects, hence truthy and non-nullish. Every possible
      // receiver must prove that exact member before a logical RHS is skipped.
      knownStateHandle =
        targets.length > 0 &&
        targets.every((container) => {
          if (container.unknownAlternative) return false;
          const sourceValues = sourceValueCandidates(container);
          return sourceValues.length > 0
            ? sourceValues.every(
                (source) => source.kind === 'object' && source.members.get(member)?.kind === 'state'
              )
            : memberSemantics(container.semanticMap?.get(member)).length > 0;
        });
    }
    if (
      knownStateHandle &&
      (operator === ts.SyntaxKind.BarBarEqualsToken ||
        operator === ts.SyntaxKind.QuestionQuestionEqualsToken)
    )
      return;
    const definitelyRunsRight =
      operator === ts.SyntaxKind.AmpersandAmpersandEqualsToken && knownStateHandle;
    if (definitelyRunsRight) scope.definitelyReachedLogicalAssignments.add(node);
    try {
      walk(node.right, scope, tokens, exposures, rootInventory);
    } finally {
      if (definitelyRunsRight) scope.definitelyReachedLogicalAssignments.delete(node);
    }
    writeTokenMember(
      node.left,
      plainAssignment || logicalAssignment ? evaluateTokenGraph(node.right, scope) : undefined,
      scope,
      !plainAssignment ||
        isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
        isDeferredWrite(
          node,
          enclosingFunction(scopeOwningValue(resolvedBefore, scope)?.node ?? null)
        )
    );
    if (resolvedBefore) {
      // `const alias = controls` names the same object, and both bindings hold
      // the one resolved value, so the member moves on that value rather than
      // on a copy rebound to whichever name the write happened to use.
      const resolved = resolvedBefore;
      // A base that may be either of two objects writes to both tables.
      const targets = resolved?.containers ?? (resolved ? [resolved] : []);
      const writesRight =
        plainAssignment ||
        (operator === ts.SyntaxKind.AmpersandAmpersandEqualsToken && knownStateHandle);
      const rightBinding = writesRight ? resolveBinding(node.right, scope) : null;
      const written = bindingSemantics(rightBinding);
      const writtenSource = sourceValueCandidates(rightBinding);
      for (const container of targets) {
        const sourceWrite = writtenSource.length === 1 && hasSourceHookProvenance(writtenSource[0]);
        const unknownWrite = !writesRight || (written.length === 0 && !sourceWrite);
        // The scope that owns the container object, not the one that declares
        // the name written through: an alias declared inside a callback would
        // otherwise make the write look ordered against itself.
        const declaring =
          scopeOwningValue(container, scope) ??
          (ts.isIdentifier(base) ? findDeclaringScope(scope, base.text) : null);
        const uncertain =
          isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
          isDeferredWrite(node, enclosingFunction(declaring?.node ?? null)) ||
          targets.length > 1 ||
          (logicalAssignment && !knownStateHandle) ||
          // A key this cannot read may name any member the container has.
          member === null;
        if (written.length > 0 && !container.semanticMap) container.semanticMap = new Map();
        rememberLocalContainerSemantics(container);
        const keys =
          member === null
            ? [
                ...new Set([
                  ...(container.semanticMap?.keys() ?? []),
                  ...(container.sourceValue?.kind === 'object'
                    ? container.sourceValue.members.keys()
                    : []),
                ]),
              ]
            : [member];
        // Any subsequent write retires a previous semantic-only proof. A new
        // proof is admitted below only after a definite local-state write.
        const localProofs = container.semanticMap
          ? definitiveLocalMemberWrites.get(container.semanticMap)
          : undefined;
        if (member === null) localProofs?.clear();
        else localProofs?.delete(member);
        // A semantic-only local state has no source declaration to place in
        // the summary graph. Its local semantic map below is authoritative;
        // leave the cached source member unchanged rather than inserting an
        // undefined candidate into a HookSourceValue map.
        if (
          container.sourceValue?.kind === 'object' &&
          (unknownWrite || writtenSource.length > 0)
        ) {
          // Summary values are cached for the whole source graph. Never mutate
          // their member map in place: a write in one walked file must not
          // change what a later file observes from the same producer.
          const previousSource = container.sourceValue;
          const previousCandidates = sourceValueCandidates(container);
          const nextMembers = new Map(previousSource.members);
          if (unknownWrite) {
            const unknown: HookSourceValue = {
              kind: 'unknown',
              reason: 'possibly overwritten member',
            };
            if (member === null) {
              for (const key of nextMembers.keys()) nextMembers.set(key, unknown);
            } else {
              nextMembers.set(member, unknown);
            }
          } else {
            for (const key of keys) nextMembers.set(key, writtenSource[0]);
          }
          const nextSource: HookSourceValue = { ...previousSource, members: nextMembers };
          // The write reaches every version the container may hold, not only
          // the newest one: the container may hold an older graph, and the
          // write reached the container. A version that does not carry the
          // member the write names receives it as the runtime would.
          const others: Array<{ version: HookSourceValue; next: HookSourceValue }> = [];
          for (const version of scope.versions.versions(previousSource)) {
            if (version === previousSource || version.kind !== 'object') continue;
            const otherMembers = new Map(version.members);
            if (unknownWrite) {
              const unknown: HookSourceValue = {
                kind: 'unknown',
                reason: 'possibly overwritten member',
              };
              if (member === null) {
                for (const key of otherMembers.keys()) otherMembers.set(key, unknown);
              } else {
                otherMembers.set(member, unknown);
              }
            } else {
              for (const key of member === null ? [...otherMembers.keys()] : [member]) {
                otherMembers.set(key, writtenSource[0]);
              }
            }
            others.push({ version, next: { ...version, members: otherMembers } });
          }
          container.sourceValue = nextSource;
          const nextCandidates = uncertain
            ? [nextSource, ...previousCandidates, previousSource, ...others.map((o) => o.next)]
            : [nextSource, ...previousCandidates.slice(1), ...others.map((o) => o.next)];
          if (nextCandidates.length > 1 || container.sourceValues)
            container.sourceValues = [...new Set(nextCandidates)];

          // Aliases hold the same object identity. Keep their local source
          // pointer in sync without touching the cached summary object.
          for (let owner: CollectorScope | null = scope; owner; owner = owner.parent) {
            for (const held of owner.bindings.values()) {
              if (held === container || held.sourceValue !== previousSource) continue;
              held.sourceValue = nextSource;
              if (uncertain) {
                held.sourceValues = [
                  ...new Set([nextSource, ...(held.sourceValues ?? []), previousSource]),
                ];
              } else if (held.sourceValues) {
                held.sourceValues = [
                  nextSource,
                  ...held.sourceValues.filter((candidate) => candidate !== previousSource),
                ];
              }
              // Only this member changed. Other entries may carry newer
              // local-state semantics absent from the immutable source graph.
              if (held.semanticMap && held.semanticMap !== container.semanticMap) {
                if (unknownWrite) {
                  if (member === null) held.semanticMap.clear();
                  else held.semanticMap.delete(member);
                } else if (written.length > 0) {
                  const semantics = mergeSourceSemantics(sourceValueCandidates(held));
                  for (const key of keys) {
                    const next = semantics.get(key);
                    if (next !== undefined) held.semanticMap.set(key, next);
                  }
                }
              }
            }
          }
          // The other versions are propagated first, so the graph the
          // container holds now stays the newest one the name holds.
          for (const other of others) {
            propagateSourceReference(scope, other.version, other.next, uncertain);
          }
          propagateSourceReference(scope, previousSource, nextSource, uncertain);
        }
        if (unknownWrite) {
          // An unknown member write can replace the state handle with any
          // runtime value. Do not retain a stale local proof for that member;
          // a dynamic key invalidates every known member.
          if (member === null) container.semanticMap?.clear();
          else container.semanticMap?.delete(member);
        } else if (written.length > 0 && container.semanticMap) {
          for (const key of keys) {
            const previous = memberSemantics(container.semanticMap.get(key));
            const kept = uncertain
              ? previous.filter((candidate) => !written.includes(candidate))
              : [];
            container.semanticMap.set(key, [...written, ...kept]);
            if (!uncertain && writtenSource.length === 0) {
              let proofs = definitiveLocalMemberWrites.get(container.semanticMap);
              if (!proofs) {
                proofs = new Map();
                definitiveLocalMemberWrites.set(container.semanticMap, proofs);
              }
              proofs.set(key, {
                sourceValue: container.sourceValue,
                entry: container.semanticMap.get(key),
              });
            }
          }
        }
      }
    }
    return;
  }

  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    (ts.isObjectLiteralExpression(unwrapTransparent(node.left)) ||
      ts.isArrayLiteralExpression(unwrapTransparent(node.left)))
  ) {
    walk(node.right, scope, tokens, exposures, rootInventory);
    const invalidatePattern = (target: ts.Node): void => {
      const value = unwrapTransparent(target);
      if (ts.isObjectLiteralExpression(value)) {
        for (const property of value.properties) {
          if (ts.isPropertyAssignment(property)) invalidatePattern(property.initializer);
          else if (ts.isShorthandPropertyAssignment(property)) invalidatePattern(property.name);
          else if (ts.isSpreadAssignment(property)) invalidatePattern(property.expression);
        }
      } else if (ts.isArrayLiteralExpression(value)) {
        for (const element of value.elements) invalidatePattern(element);
      } else if (ts.isSpreadElement(value)) invalidatePattern(value.expression);
      else if (
        ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.EqualsToken
      )
        invalidatePattern(value.left);
      else if (ts.isIdentifier(value)) {
        (findDeclaringScope(scope, value.text) ?? scope).bindings.set(value.text, {
          ...emptyValue(),
          unknownAlternative: true,
          opaque: true,
        });
      } else if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) {
        walk(value, scope, tokens, exposures, rootInventory);
        const key = memberName(value);
        const owner = memberOwner(value);
        if (!owner) return;
        const resolved = resolveExpression(owner, scope);
        for (const held of resolved.containers ?? [resolved]) {
          const previous = held.sourceValue;
          if (previous?.kind === 'object') {
            for (
              let ownerScope: CollectorScope | null = scope;
              ownerScope;
              ownerScope = ownerScope.parent
            ) {
              for (const alias of ownerScope.bindings.values()) {
                if (alias.sourceValue !== previous) continue;
                if (key === null) alias.semanticMap?.clear();
                else alias.semanticMap?.delete(key);
              }
            }
            const members = new Map(previous.members);
            for (const member of key === null ? [...members.keys()] : [key])
              members.set(member, { kind: 'unknown', reason: 'destructured member write' });
            propagateSourceReference(scope, previous, { ...previous, members });
          }
          if (key === null) held.semanticMap?.clear();
          else held.semanticMap?.delete(key);
        }
      }
    };
    invalidatePattern(node.left);
    return;
  }

  if (
    ts.isBinaryExpression(node) &&
    ts.isIdentifier(node.left) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken)
  ) {
    const leftId = node.left;
    const held = resolveBinding(leftId, scope);
    const sources = sourceValueCandidates(held);
    const knownHandle =
      !held.unknownAlternative &&
      (sources.length > 0
        ? sources.every((value) => value.kind === 'state')
        : bindingSemantics(held).length > 0);
    if (knownHandle && node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandEqualsToken)
      return;
    if (knownHandle) scope.definitelyReachedLogicalAssignments.add(node);
    try {
      walk(node.right, scope, tokens, exposures, rootInventory);
      if (knownHandle) assignIdentifierBinding(node, leftId, scope, exposures);
      else
        (findDeclaringScope(scope, leftId.text) ?? scope).bindings.set(leftId.text, {
          ...emptyValue(),
          unknownAlternative: true,
          opaque: true,
        });
    } finally {
      if (knownHandle) scope.definitelyReachedLogicalAssignments.delete(node);
    }
    return;
  }

  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(node.left)
  ) {
    // A reassignment moves the handle for every read that follows it, so the
    // binding has to move with it rather than stay at its declaration.
    walk(node.right, scope, tokens, exposures, rootInventory);
    assignIdentifierBinding(node, node.left, scope, exposures);
    return;
  }

  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'tw'
  ) {
    for (const arg of node.arguments) {
      const values = resolveExpression(arg, scope).strings.flatMap(splitTokens);
      for (const token of values) tokens.add(token);
      if (!values.length || !rootInventory?.templateTokens) continue;

      // Every token in this argument has the same target in this invocation.
      const expression = outerTransparent(node);
      const parent = expression.parent;
      const canonical = isCanonicalStyleHandle(node, scope);
      if (
        isTemplateStyleCall(node, scope) ||
        (canonical && isOwnedDecorationStyleArgument(expression, scope))
      ) {
        for (const token of values) rootInventory.templateTokens.add(token);
      } else if (
        canonical &&
        rootInventory.styleHandleUsage &&
        (isConstStyleBinding(parent, expression) ||
          isLocalStyleMember(parent, scope) ||
          isLocalStyleTuple(parent))
      ) {
        const usage = decorationStyleUsage(rootInventory.styleHandleUsage, styleHandleOrigin(node));
        usage.declarationSeen = true;
        for (const token of values) usage.tokens.add(token);
      } else {
        const unclassified = !isFeedbackStyleTwCall(node);
        for (const token of values) {
          rootInventory.nonTemplateTokens?.add(token);
          if (unclassified) rootInventory.unclassifiedTokens?.add(token);
        }
      }
    }
  }

  if (ts.isCallExpression(node) && isFeedbackStyleUseCall(node)) {
    const usedTokens = collectTwTokens(node, scope, exposures);
    // A pre-bound handle has no inline tw() node in the consuming helper.
    // Runtime-only Rules still apply these raw tokens, even when their private
    // State deliberately has no Web selector prefix. Collect the actual use,
    // including handles reached from imported module constants.
    for (const token of usedTokens) tokens.add(token);
    if (rootInventory)
      recordRootTokens(rootInventory, node, usedTokens, isInsideRuleCall(node) ? 'rule' : 'setup');
  }

  if (ts.isCallExpression(node) && isPropertyNamed(node.expression, 'rule')) {
    // The 0.4 form of a rule carries its style itself instead of an intent.
    const style = ruleProperty(node, 'style');
    if (rootInventory && style)
      recordRootTokens(
        rootInventory,
        style,
        new Set(resolveExpression(style, scope).strings.flatMap(splitTokens)),
        'rule'
      );
    collectRuleVariantTokens(node, scope, tokens, exposures, rootInventory?.nonTemplateTokens);
  }

  // The callee and the arguments are evaluated in order, and the call
  // receives the objects its arguments denoted while they were evaluated.
  if (ts.isCallExpression(node)) {
    walk(node.expression, scope, tokens, exposures, rootInventory);
    const helper = sourceFunctionForCall(node, scope);
    const mutation = hookSourceCallMutation(node);
    // The receiver is evaluated before the arguments, so the container it
    // denotes is captured before they are walked: a later argument that
    // rebinds the name does not move the mutation onto the container the
    // name holds afterwards.
    const receiver = receiverContainerValues(node, scope);
    const tokenReceiverNode = memberOwner(node.expression);
    const tokenReceiver = tokenReceiverNode
      ? evaluateTokenGraph(tokenReceiverNode, scope)
      : undefined;
    // The callee is evaluated before the arguments as well, so the proof that
    // it reads the receiver it is called on is captured before they are
    // walked: a later argument that rebinds a name cannot change what the
    // callee denoted. The proof reads the member from the graph the receiver
    // holds now, so a member a write replaced is not exempt.
    const readsOnly = provenAccessorCallee(node, scope, receiver);
    const tokenJoinReadOnly = provenTokenJoin(node, scope, tokenReceiver);
    const tokenIncludesReadOnly = provenTokenIncludes(node, scope, tokenReceiver);
    const captured: CapturedCallArgument[] = [];
    for (const argument of node.arguments) {
      const inner = unwrapTransparent(argument);
      // An assignment expression stands for the value it assigned.
      const assigned =
        ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ? inner.right
          : inner;
      const values = containerArgumentValues(assigned, scope);
      const parameter = helper?.node.parameters[captured.length];
      let whenStateSources = parameter ? captureStatePresenceSources(argument, scope) : undefined;
      // Ordinary calls have no parameter environment to populate. Resolving
      // every argument here would undo containerArgumentValues' fast path
      // and expand source candidates even when no helper can consume them.
      let binding =
        parameter && !parameter.dotDotDotToken ? resolveBinding(assigned, scope) : undefined;
      if (
        binding &&
        !binding.unknownAlternative &&
        whenStateSources?.length === 0 &&
        ts.isObjectLiteralExpression(inner)
      ) {
        // A fresh, passively read flat State bag has real own data fields even
        // though the legacy literal binding retained only its semantic map.
        // Capture one actual source graph for this invocation and share it with
        // the ordinary binding/mutation tracker. A detached proof-only copy
        // would miss a later write or escape through the callee's parameter.
        const source = sourceSummaryValue(inner, scope);
        const sources = source?.resolvedValues ?? (source ? [source.resolved.value] : []);
        if (
          sources.length > 0 &&
          sources.every(
            (value) =>
              value.kind === 'object' &&
              sourceMembersProven(value) &&
              [...value.members.values()].every((member) => member.kind === 'state')
          )
        ) {
          binding = { ...binding, sourceValue: sources[0], sourceValues: sources };
          whenStateSources = sources;
          values.push(...sources);
        }
      }
      captured.push({
        argument,
        whenStateSources,
        binding,
        scalar: parameter && !parameter.dotDotDotToken ? capturedRuleScalar(assigned, scope) : null,
        values,
        tokenGraph: evaluateTokenGraph(assigned, scope),
        source:
          mutation.kind === 'copy' && mutation.sources.includes(captured.length)
            ? copySourceValue(assigned, scope)
            : undefined,
      });
      walk(argument, scope, tokens, exposures, rootInventory);
    }
    // Scalar leaves cannot be changed by either mutation pass. Only a helper
    // or a captured mutable container needs producer admission; ordinary
    // scalar calls must not repeatedly resolve an unused source identity.
    const tokenReadsOnly = readsOnly || tokenJoinReadOnly || tokenIncludesReadOnly;
    let sourceMutation = !readsOnly && hasMutableSourceContainer(receiver);
    let tokenMutation =
      !tokenReadsOnly &&
      (tokenReceiver?.kind === 'object' ||
        tokenReceiver?.kind === 'array' ||
        tokenReceiver?.kind === 'union');
    for (const entry of captured) {
      sourceMutation ||= hasMutableSourceContainer(entry.values);
      tokenMutation ||=
        entry.tokenGraph?.kind === 'object' ||
        entry.tokenGraph?.kind === 'array' ||
        entry.tokenGraph?.kind === 'union';
    }
    const authoredProducer =
      (helper !== null || sourceMutation || tokenMutation) &&
      (scope.sourceSummary?.isAuthoredProducerCall?.(node, node.getSourceFile()) ?? false);
    // A known function is not a purity proof. This fresh receipt additionally
    // binds the actual canonical owner, complete helper body, ordered prefix,
    // native Rule callbacks and genuine State inputs for this exact invocation.
    const inputProof =
      helper && !authoredProducer && (sourceMutation || tokenMutation)
        ? scope.sourceSummary?.proveRuleOnlyInvocation?.(node, node.getSourceFile())
        : null;
    const preservesInputs =
      inputProof?.source === node.getSourceFile() &&
      inputProof?.call === node &&
      inputProof?.helper === helper?.node;
    if (helper && !authoredProducer)
      collectSourceFunctionCall(node, helper, captured, scope, tokens, rootInventory);
    if (sourceMutation && !preservesInputs)
      applyCallSourceMutation(
        node,
        scope,
        captured,
        receiver,
        readsOnly,
        mutation,
        authoredProducer
      );
    if (tokenMutation && !preservesInputs)
      applyTokenCallMutation(
        node,
        scope,
        captured.map((entry) => entry.tokenGraph),
        tokenReceiver,
        tokenReadsOnly,
        mutation,
        authoredProducer
      );
    return;
  }

  ts.forEachChild(node, (child) => walk(child, scope, tokens, exposures, rootInventory));
}

function isTemplateStyleCall(node: ts.CallExpression, scope: CollectorScope): boolean {
  // No wrapper can receive the handle before the Template node does.
  const style = node.parent;
  if (
    !ts.isPropertyAssignment(style) ||
    style.initializer !== node ||
    getPropertyName(style.name) !== 'style'
  )
    return false;
  const props = style.parent;
  const call = props.parent;
  if (
    !ts.isObjectLiteralExpression(props) ||
    !ts.isCallExpression(call) ||
    call.arguments[1] !== props ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.name.text !== 'el' ||
    !ts.isIdentifier(call.expression.expression)
  )
    return false;

  const render = ts.findAncestor(call, ts.isFunctionLike);
  if (!render || !(ts.isArrowFunction(render) || ts.isFunctionExpression(render))) return false;
  const parameter = render.parameters[0];
  const receiver = call.expression.expression.text;
  if (
    !parameter ||
    !ts.isIdentifier(parameter.name) ||
    parameter.name.text !== receiver ||
    parameter.initializer ||
    parameter.dotDotDotToken
  )
    return false;

  // Only a directly returned callback in canonical definePrototype.setup
  // establishes the renderer receiver. Arbitrary functions named el do not.
  const body = render.body;
  const returned =
    ts.isBlock(body) && body.statements.length === 1 && ts.isReturnStatement(body.statements[0])
      ? body.statements[0].expression
      : body;
  // Follow only literal Template structure to the return value, never an
  // opaque wrapper, alias, spread or a call on another receiver.
  for (let current: ts.Expression = call; current !== returned; ) {
    const parent = current.parent;
    if (ts.isArrayLiteralExpression(parent) && parent.elements.includes(current)) {
      current = parent;
      continue;
    }
    if (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      ts.isIdentifier(parent.expression.expression) &&
      parent.expression.expression.text === receiver &&
      parent.expression.name.text === 'el' &&
      ((parent.arguments.length === 3 && parent.arguments[2] === current) ||
        (parent.arguments.length === 2 && parent.arguments[1] === current))
    ) {
      current = parent;
      continue;
    }
    return false;
  }
  const setup = ts.findAncestor(render.parent, ts.isFunctionLike);
  if (
    !setup ||
    !ts.isMethodDeclaration(setup) ||
    !ts.isReturnStatement(render.parent) ||
    render.parent.expression !== render ||
    render.parent.parent !== setup.body
  )
    return false;
  if (!isCanonicalPrototypeSetup(setup, scope)) return false;

  let safe = true;
  function check(current: ts.Node): void {
    if (ts.isIdentifier(current) && current.text === receiver && current !== parameter.name) {
      const access = current.parent;
      // Reject shadowing, reassignment, method replacement and escaping the
      // receiver to helpers; only direct renderer calls prove this bounded case.
      if (
        !(
          ts.isPropertyAccessExpression(access) &&
          access.expression === current &&
          ['el', 'slot', 'decoration'].includes(access.name.text) &&
          ts.isCallExpression(access.parent) &&
          access.parent.expression === access
        )
      )
        safe = false;
    }
    ts.forEachChild(current, check);
  }
  check(render);
  // A local tw binding would invalidate the canonical direct initializer too.
  function checkTw(current: ts.Node): void {
    if (
      (ts.isVariableDeclaration(current) ||
        ts.isParameter(current) ||
        ts.isBindingElement(current) ||
        ts.isFunctionDeclaration(current)) &&
      current.name &&
      ts.isIdentifier(current.name) &&
      current.name.text === 'tw'
    )
      safe = false;
    ts.forEachChild(current, checkTw);
  }
  checkTw(setup);
  return safe;
}

function isCanonicalPrototypeSetup(
  setup: ts.FunctionLikeDeclaration,
  scope: CollectorScope,
  requireTw = true
): boolean {
  const summary = scope.sourceSummary;
  if (!summary || (requireTw && !hasCanonicalCoreImport(setup.getSourceFile(), 'tw'))) return false;
  if (ts.isMethodDeclaration(setup)) return summary.isCanonicalPrototypeSetupProperty(setup);
  if (
    (ts.isArrowFunction(setup) || ts.isFunctionExpression(setup)) &&
    ts.isPropertyAssignment(setup.parent) &&
    setup.parent.initializer === setup
  )
    return summary.isCanonicalPrototypeSetupProperty(setup.parent);

  const binding = decorationHelperBinding(setup);
  if (!binding) return false;
  const statement = ts.isVariableDeclaration(binding) ? binding.parent.parent : binding;
  const references = inspectedHelperReferences(setup, binding, statement, scope);
  return (
    references.length > 0 &&
    references.every((reference) => {
      const property = outerTransparent(reference).parent;
      return (
        ((ts.isPropertyAssignment(property) &&
          unwrapTransparent(property.initializer) === reference) ||
          (ts.isShorthandPropertyAssignment(property) && property.name === reference)) &&
        summary.isCanonicalPrototypeSetupProperty(property)
      );
    })
  );
}

function hasCanonicalCoreImport(source: ts.SourceFile, name: string): boolean {
  return source.statements.some(
    (statement) =>
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteralLike(statement.moduleSpecifier) &&
      statement.moduleSpecifier.text === '@proto.ui/core' &&
      !statement.importClause?.isTypeOnly &&
      !!statement.importClause?.namedBindings &&
      ts.isNamedImports(statement.importClause.namedBindings) &&
      statement.importClause.namedBindings.elements.some(
        (binding) =>
          !binding.isTypeOnly &&
          binding.name.text === name &&
          (binding.propertyName ?? binding.name).text === name
      )
  );
}

function parameterName(callback: ts.SignatureDeclaration, index = 0): string | undefined {
  const parameter = callback.parameters[index];
  return parameter &&
    !parameter.initializer &&
    !parameter.dotDotDotToken &&
    ts.isIdentifier(parameter.name)
    ? parameter.name.text
    : undefined;
}

function feedbackStyleReceiver(method: ts.Node, name: string): string | undefined {
  if (!memberIs(method, name)) return undefined;
  const style = memberOwner(method);
  const feedback = style && memberIs(style, 'style') ? memberOwner(style) : undefined;
  const receiver = feedback && memberIs(feedback, 'feedback') ? memberOwner(feedback) : undefined;
  return receiver && ts.isIdentifier(receiver) ? receiver.text : undefined;
}

function isOperationInCallback(callback: ts.Node, call: ts.Node): boolean {
  return (
    hasFunctionBody(callback) &&
    ts.findAncestor(call, ts.isFunctionLike) === callback &&
    nodeWithin(call, callback.body)
  );
}

function isDirectHelperReceiverArgument(
  node: ts.Identifier,
  summary: HookSourceSummaryContext | null | undefined
): boolean {
  const call = node.parent;
  if (!summary || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return false;
  const index = call.arguments.indexOf(node);
  if (index < 0 || call.arguments.slice(0, index).some(ts.isSpreadElement)) return false;
  const helper = summary.resolveSourceFunction(call.expression, call.getSourceFile());
  const receiver = helper && parameterName(helper, index);
  return !!receiver && !!helper && receiverUsesAreDirect(helper, receiver);
}

function receiverUsesAreDirect(
  callback: ts.FunctionLikeDeclaration,
  receiver: string,
  allowedArguments: ReadonlySet<ts.Node> = new Set(),
  helper?: ts.Node,
  summary?: HookSourceSummaryContext | null
): boolean {
  if (!hasFunctionBody(callback)) return false;
  let safe = true;
  function check(node: ts.Node): void {
    if (!safe || node === helper || ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node)) {
      if (
        node.text === receiver &&
        !allowedArguments.has(node) &&
        !isDirectHelperReceiverArgument(node, summary)
      ) {
        let access: ts.Node = node;
        while (
          (ts.isPropertyAccessExpression(access.parent) ||
            ts.isElementAccessExpression(access.parent)) &&
          access.parent.expression === access
        )
          access = access.parent;
        if (
          access === node ||
          !ts.isCallExpression(access.parent) ||
          access.parent.expression !== access
        )
          safe = false;
      }
      if (node.text === 'tw' && isDeclarationName(node)) safe = false;
    }
    ts.forEachChild(node, check);
  }
  check(callback.body);
  return safe;
}

function decorationHelperBinding(
  helper: ts.FunctionLikeDeclaration
):
  | ts.FunctionDeclaration
  | (ts.VariableDeclaration & { readonly name: ts.Identifier })
  | undefined {
  if (ts.isFunctionDeclaration(helper)) {
    const defaultExport = helper.modifiers?.some(
      (item) => item.kind === ts.SyntaxKind.DefaultKeyword
    );
    return helper.name || defaultExport ? helper : undefined;
  }
  if (!ts.isArrowFunction(helper) && !ts.isFunctionExpression(helper)) return undefined;
  const expression = outerTransparent(helper);
  return isConstStyleBinding(expression.parent, expression) ? expression.parent : undefined;
}

function inspectedHelperReferences(
  helper: ts.FunctionLikeDeclaration,
  binding: ts.FunctionDeclaration | (ts.VariableDeclaration & { readonly name: ts.Identifier }),
  statement: ts.Node,
  scope: CollectorScope
): ts.Node[] {
  const summary = scope.sourceSummary;
  if (!summary) return [];
  const cache = scope.decorationHelperUses;
  const cached = cache?.byHelper.get(helper);
  if (cached) return cached;
  const source = helper.getSourceFile();
  const localName = binding.name?.text;
  const exported =
    (ts.canHaveModifiers(statement) &&
      ts.getModifiers(statement)?.some((item) => item.kind === ts.SyntaxKind.ExportKeyword)) ||
    (localName &&
      source.statements.some((item) => {
        if (ts.isExportAssignment(item) && !item.isExportEquals) {
          const value = unwrapTransparent(item.expression);
          return ts.isIdentifier(value) && value.text === localName;
        }
        return (
          ts.isExportDeclaration(item) &&
          !item.isTypeOnly &&
          !item.moduleSpecifier &&
          item.exportClause &&
          ts.isNamedExports(item.exportClause) &&
          item.exportClause.elements.some(
            (entry) => !entry.isTypeOnly && (entry.propertyName ?? entry.name).text === localName
          )
        );
      }));
  const files = exported ? cache?.files : [source];
  const helperOrigin = styleHandleOrigin(helper);
  if (!files?.some((file) => file.fileName === source.fileName)) return [];
  const references: ts.Node[] = [];
  for (const file of files) {
    if (exported && summary.hasDynamicImportOfFunction(file, helper)) {
      // The import can expose the helper without a statically known call site.
      const unverified: ts.Node[] = [];
      cache?.byHelper.set(helper, unverified);
      return unverified;
    }
    // Only the defining file also needs the helper's local binding. Elsewhere
    // the same imported names are resolved for every export in this collection.
    const name = file.fileName === source.fileName ? localName : undefined;
    const imports = exported && !name ? cache?.imports : undefined;
    const indexed = imports?.get(file);
    if (indexed) {
      for (const reference of indexed.get(helperOrigin) ?? []) references.push(reference);
      for (const escape of indexed.get(null) ?? []) references.push(escape);
      continue;
    }
    const index = imports && new Map<string | null, ts.Node[]>();
    if (index) imports?.set(file, index);
    const names = new Set<string>(name ? [name] : []);
    const namespaces = new Set<string>();
    if (exported) {
      for (const declaration of file.statements) {
        if (
          !ts.isImportDeclaration(declaration) ||
          declaration.importClause?.isTypeOnly ||
          !ts.isStringLiteralLike(declaration.moduleSpecifier) ||
          (!declaration.moduleSpecifier.text.startsWith('.') &&
            !summary.resolveRegisteredSourceImport(file, declaration.moduleSpecifier.text))
        )
          continue;
        const bindings = declaration.importClause?.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) {
          namespaces.add(bindings.name.text);
        } else if (bindings && ts.isNamedImports(bindings)) {
          for (const item of bindings.elements) if (!item.isTypeOnly) names.add(item.name.text);
        }
        if (declaration.importClause?.name) names.add(declaration.importClause.name.text);
      }
    }
    if (!names.size && !namespaces.size) continue;
    function record(node: ts.Node, origin: string | null): void {
      if (origin === null || origin === helperOrigin) references.push(node);
      if (!index) return;
      const entries = index.get(origin);
      if (entries) entries.push(node);
      else index.set(origin, [node]);
    }
    function find(node: ts.Node): void {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node))
        return;
      if (
        ts.isExportAssignment(node) &&
        !node.isExportEquals &&
        ts.isIdentifier(unwrapTransparent(node.expression))
      )
        return;
      if (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
        ts.isIdentifier(node.expression) &&
        namespaces.has(node.expression.text)
      ) {
        if (
          ts.isElementAccessExpression(node) &&
          !ts.isStringLiteralLike(node.argumentExpression)
        ) {
          record(node.expression, null);
          return;
        }
        const resolved = summary!.resolveSourceFunction(node, file);
        if (resolved) record(node, styleHandleOrigin(resolved));
        return;
      }
      if (ts.isIdentifier(node) && (names.has(node.text) || namespaces.has(node.text))) {
        const parent = node.parent;
        if (!isDeclarationName(node) || ts.isShorthandPropertyAssignment(parent)) {
          // An escaped namespace can expose the helper to unverified calls.
          if (namespaces.has(node.text)) record(node, null);
          else {
            const resolved = summary!.resolveSourceFunction(node, file);
            if (resolved) record(node, styleHandleOrigin(resolved));
          }
        }
      }
      ts.forEachChild(node, find);
    }
    find(file);
  }
  cache?.byHelper.set(helper, references);
  return references;
}

function decorationBindingOrigin(
  binding: ts.VariableDeclaration | undefined
): { owner: ts.FunctionLikeDeclaration; definition: string } | undefined {
  const initializer = binding?.initializer && unwrapTransparent(binding.initializer);
  if (
    !binding ||
    !initializer ||
    !isConstStyleBinding(binding, binding.initializer) ||
    !ts.isCallExpression(initializer)
  )
    return undefined;
  const owner = ts.findAncestor(binding, ts.isFunctionLike);
  const definition = feedbackStyleReceiver(initializer.expression, 'declareDecoration');
  return hasFunctionBody(owner) && definition ? { owner, definition } : undefined;
}

function referencedDecorationTarget(
  reference: ts.Node,
  summary: HookSourceSummaryContext
): DecorationTargetOrigin | undefined {
  const seen = new Set<ts.Node>();
  for (let node: ts.Node = reference; ts.isIdentifier(node); ) {
    const binding = summary.resolveStableSourceBinding(node);
    if (!binding || seen.has(binding)) return undefined;
    seen.add(binding);
    if (ts.isParameter(binding)) return { owner: binding.parent, parameter: binding };
    if (!binding.initializer) return undefined;
    node = unwrapTransparent(binding.initializer);
    if (!ts.isIdentifier(node)) return decorationBindingOrigin(binding);
  }
  return undefined;
}

function hasVerifiedDecorationHelperCalls(
  helper: ts.FunctionLikeDeclaration,
  receiver: string,
  scope: CollectorScope,
  targetOrigin: DecorationTargetOrigin | undefined,
  active = new Set<string>()
): boolean {
  const binding = decorationHelperBinding(helper);
  if (
    !binding ||
    !hasFunctionBody(helper) ||
    helper.asteriskToken ||
    helper.modifiers?.some((item) => item.kind === ts.SyntaxKind.AsyncKeyword) ||
    !scope.sourceSummary
  )
    return false;
  const origin = styleHandleOrigin(helper);
  if (active.has(origin)) return false;
  active.add(origin);
  try {
    const statement = ts.isVariableDeclaration(binding) ? binding.parent.parent : binding;
    const references = inspectedHelperReferences(helper, binding, statement, scope);
    const receiverIndex = helper.parameters.findIndex(
      (_, index) => parameterName(helper, index) === receiver
    );
    const receivesDefinition = receiverIndex !== -1;
    const targetIndex = targetOrigin?.parameter
      ? helper.parameters.indexOf(targetOrigin.parameter)
      : -1;
    if (targetOrigin?.parameter && targetIndex < 0) return false;
    const callers = new Map<
      ts.FunctionLikeDeclaration,
      {
        definition: string;
        arguments: Set<ts.Node>;
        targets: Array<DecorationTargetOrigin | undefined>;
      }
    >();
    for (const reference of references) {
      const call = reference.parent;
      const owner = ts.findAncestor(reference, ts.isFunctionLike);
      if (
        !ts.isCallExpression(call) ||
        call.expression !== reference ||
        !hasFunctionBody(owner) ||
        !isOperationInCallback(owner, call)
      )
        return false;
      const provided = call.arguments[receiverIndex];
      if (
        receivesDefinition
          ? !provided ||
            !ts.isIdentifier(provided) ||
            call.arguments.slice(0, receiverIndex).some(ts.isSpreadElement)
          : statement.parent !== owner.body ||
            helper.parameters.some(
              (parameter) => !ts.isIdentifier(parameter.name) || parameter.name.text === receiver
            )
      )
        return false;
      const definition =
        receivesDefinition && provided && ts.isIdentifier(provided) ? provided.text : receiver;
      const existing = callers.get(owner);
      if (existing && existing.definition !== definition) return false;
      const facts = existing ?? { definition, arguments: new Set(), targets: [] };
      let forwarded = targetOrigin;
      if (targetIndex >= 0) {
        const supplied = call.arguments[targetIndex];
        if (
          !supplied ||
          !ts.isIdentifier(supplied) ||
          call.arguments.slice(0, targetIndex).some(ts.isSpreadElement)
        )
          return false;
        forwarded = referencedDecorationTarget(supplied, scope.sourceSummary);
        if (
          !forwarded ||
          (forwarded.owner !== owner &&
            (forwarded.parameter ||
              !hasFunctionBody(forwarded.owner) ||
              !nodeWithin(owner, forwarded.owner.body)))
        )
          return false;
      }
      facts.targets.push(forwarded);
      if (receivesDefinition && provided) facts.arguments.add(provided);
      callers.set(owner, facts);
    }
    return (
      callers.size > 0 &&
      [...callers].every(([owner, facts]) => {
        if (
          !receiverUsesAreDirect(
            owner,
            facts.definition,
            facts.arguments,
            helper,
            scope.sourceSummary
          )
        )
          return false;
        return facts.targets.every((target) => {
          // A parameter is still unresolved even when it belongs to this caller.
          const reachedOrigin = !!target && target.owner === owner && !target.parameter;
          if (reachedOrigin && facts.definition !== target.definition) return false;
          const pending = reachedOrigin ? undefined : target;
          return isCanonicalPrototypeSetup(owner, scope, false)
            ? !pending && parameterName(owner) === facts.definition
            : hasVerifiedDecorationHelperCalls(owner, facts.definition, scope, pending, active);
        });
      })
    );
  } finally {
    active.delete(origin);
  }
}

function decorationRuleInvocation(
  rule: ts.Node,
  spec: ts.Node
): { owner: ts.FunctionLikeDeclaration; definition: string } | undefined {
  if (
    !ts.isCallExpression(rule) ||
    rule.arguments[0] !== spec ||
    !memberIs(rule.expression, 'rule')
  )
    return undefined;
  const owner = ts.findAncestor(rule, ts.isFunctionLike);
  const receiver = memberOwner(rule.expression);
  return hasFunctionBody(owner) &&
    receiver &&
    ts.isIdentifier(receiver) &&
    isOperationInCallback(owner, rule)
    ? { owner, definition: receiver.text }
    : undefined;
}

function decorationRuleCaller(
  intent: ts.Node,
  scope: CollectorScope
): { owner: ts.FunctionLikeDeclaration; definition: string } | undefined {
  const summary = scope.sourceSummary;
  if (
    (!ts.isMethodDeclaration(intent) &&
      !ts.isPropertyAssignment(intent) &&
      !ts.isShorthandPropertyAssignment(intent)) ||
    !summary?.isSelectedSourceProperty(intent, 'intent')
  )
    return undefined;
  const config = intent.parent;
  const declaration = config.parent;
  const direct = decorationRuleInvocation(declaration, config);
  if (direct) return direct;
  if (!isConstStyleBinding(declaration, config)) return undefined;
  const declarationName = declaration.name;
  const owner = ts.findAncestor(declaration, ts.isFunctionLike);
  if (
    !hasFunctionBody(owner) ||
    summary.resolveStableSourceBinding(declarationName) !== declaration
  )
    return undefined;
  let origin: { owner: ts.FunctionLikeDeclaration; definition: string } | undefined;
  let escaped = false;
  function visit(node: ts.Node): void {
    if (escaped || ts.isTypeNode(node)) return;
    if (
      ts.isIdentifier(node) &&
      node !== declarationName &&
      node.text === declarationName.text &&
      (!isDeclarationName(node) || ts.isShorthandPropertyAssignment(node.parent)) &&
      summary!.resolveStableSourceBinding(node) === declaration
    ) {
      const caller = decorationRuleInvocation(node.parent, node);
      if (
        !caller ||
        caller.owner !== owner ||
        (origin && origin.definition !== caller.definition)
      ) {
        escaped = true;
        return;
      }
      origin = caller;
    }
    ts.forEachChild(node, visit);
  }
  visit(owner.body);
  return escaped ? undefined : origin;
}

function referencedDecorationRuleCaller(
  callback: ts.FunctionLikeDeclaration,
  scope: CollectorScope
): { owner: ts.FunctionLikeDeclaration; definition: string } | undefined {
  const binding = decorationHelperBinding(callback);
  if (
    !binding ||
    callback.asteriskToken ||
    callback.modifiers?.some((item) => item.kind === ts.SyntaxKind.AsyncKeyword) ||
    !scope.sourceSummary
  )
    return undefined;
  const statement = ts.isVariableDeclaration(binding) ? binding.parent.parent : binding;
  let origin: { owner: ts.FunctionLikeDeclaration; definition: string } | undefined;
  for (const reference of inspectedHelperReferences(callback, binding, statement, scope)) {
    const value = outerTransparent(reference);
    const intent = value.parent;
    if (
      (ts.isPropertyAssignment(intent) && intent.initializer !== value) ||
      (ts.isShorthandPropertyAssignment(intent) && intent.name !== value)
    )
      return undefined;
    const caller = decorationRuleCaller(intent, scope);
    if (
      !caller ||
      (origin && (origin.owner !== caller.owner || origin.definition !== caller.definition))
    )
      return undefined;
    origin = caller;
  }
  return origin;
}

function isOwnedDecorationStyleArgument(
  argument: ts.Node,
  scope: CollectorScope,
  tuple = false
): boolean {
  // Follow value positions only. A nested array must be spread before it
  // can contribute any of its members to the targeted rest argument.
  let shape: 'array' | 'handle' | 'spread' = tuple ? 'array' : 'handle';
  while (true) {
    const parent = argument.parent;
    if (ts.isConditionalExpression(parent) && parent.condition !== argument) {
      argument = outerTransparent(parent);
    } else if (ts.isArrayLiteralExpression(parent) && shape !== 'array') {
      shape = 'array';
      argument = outerTransparent(parent);
    } else if (ts.isSpreadElement(parent) && shape === 'array') {
      shape = 'spread';
      argument = parent;
    } else break;
  }
  const use = argument.parent;
  if (
    shape === 'array' ||
    !ts.isCallExpression(use) ||
    !use.arguments.includes(argument as ts.Expression) ||
    !memberIs(use.expression, 'use')
  )
    return false;
  const selection = memberOwner(use.expression);
  if (!selection || !ts.isCallExpression(selection)) return false;
  const receiver = feedbackStyleReceiver(selection.expression, 'to');
  const target = selection.arguments[0];
  if (!receiver || !target || !ts.isIdentifier(target) || selection.arguments.length !== 1)
    return false;

  const callback = ts.findAncestor(use, ts.isFunctionLike);
  if (!hasFunctionBody(callback) || !isOperationInCallback(callback, use)) return false;
  let declarationOwner: ts.FunctionLikeDeclaration = callback;
  let definition = receiver;
  const intent = ts.isMethodDeclaration(callback) ? callback : outerTransparent(callback).parent;
  const ruleCaller =
    decorationRuleCaller(intent, scope) ?? referencedDecorationRuleCaller(callback, scope);
  if (ruleCaller) {
    if (
      parameterName(callback) !== receiver ||
      callback.parameters.length !== 1 ||
      receiver === target.text ||
      receiver === 'tw' ||
      !receiverUsesAreDirect(callback, receiver)
    )
      return false;
    declarationOwner = ruleCaller.owner;
    definition = ruleCaller.definition;
  }
  if (!hasFunctionBody(declarationOwner)) return false;
  const binding = findDeclaringScope(scope, target.text)?.bindings.get(
    target.text
  )?.decorationTargetDeclaration;
  // Replaying a call can expose its argument in this scope. A lexical
  // parameter still needs the same proof across every call to its helper.
  const referenceOrigin =
    scope.sourceSummary && referencedDecorationTarget(target, scope.sourceSummary);
  let targetOrigin: DecorationTargetOrigin | undefined;
  if (referenceOrigin?.parameter) {
    if (referenceOrigin.owner !== declarationOwner) return false;
    targetOrigin = referenceOrigin;
  } else {
    targetOrigin = decorationBindingOrigin(binding);
    if (!targetOrigin) return false;
    if (targetOrigin.owner === declarationOwner) {
      if (targetOrigin.definition !== definition) return false;
      targetOrigin = undefined;
    } else if (
      !hasFunctionBody(targetOrigin.owner) ||
      !nodeWithin(declarationOwner, targetOrigin.owner.body)
    )
      return false;
  }

  if (isCanonicalPrototypeSetup(declarationOwner, scope, false)) {
    if (targetOrigin || parameterName(declarationOwner) !== definition) return false;
  } else if (!hasVerifiedDecorationHelperCalls(declarationOwner, definition, scope, targetOrigin))
    return false;

  // A sibling statement may rebind the Rule intent or setup receiver. Prove
  // each access independently of the number of operations recorded.
  return receiverUsesAreDirect(
    declarationOwner,
    definition,
    undefined,
    undefined,
    scope.sourceSummary
  );
}

function isCanonicalStyleHandle(node: ts.Node, scope: CollectorScope): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'tw' &&
    !findDeclaringScope(scope, 'tw') &&
    hasCanonicalCoreImport(node.getSourceFile(), 'tw')
  );
}

function isConstStyleBinding(
  binding: ts.Node | undefined,
  initializer: ts.Node | undefined
): binding is ts.VariableDeclaration & { readonly name: ts.Identifier } {
  return (
    !!binding &&
    ts.isVariableDeclaration(binding) &&
    binding.initializer === initializer &&
    ts.isIdentifier(binding.name) &&
    isConstList(binding.parent)
  );
}

function isLocalStyleMember(property: ts.Node, scope: CollectorScope): boolean {
  if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
    return false;
  const key = getPropertyName(property.name);
  const holder = outerTransparent(property.parent);
  return Boolean(
    key &&
    isConstStyleBinding(holder.parent, holder) &&
    ts.findAncestor(holder.parent, ts.isFunctionLike) &&
    scope.sourceSummary?.isSelectedSourceProperty(property, key)
  );
}

function collectLocalStyleMembers(
  initializer: ts.Node,
  scope: CollectorScope
): Map<string, ValueBinding> | undefined {
  if (!ts.isObjectLiteralExpression(initializer)) return undefined;
  const members = new Map<string, ValueBinding>();
  for (const property of initializer.properties) {
    if (!isLocalStyleMember(property, scope)) continue;
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) continue;
    const shorthand = ts.isShorthandPropertyAssignment(property);
    const source = shorthand ? property.name : property.initializer;
    const expression = unwrapTransparent(source);
    if (!shorthand && !isCanonicalStyleHandle(expression, scope)) continue;
    const binding = resolveBinding(source, scope);
    const origin = shorthand ? binding.styleHandleOrigin : styleHandleOrigin(expression);
    const key = getPropertyName(property.name);
    if (origin && key !== null)
      members.set(key, {
        ...binding,
        styleHandleOrigin: origin,
        styleMemberDeclaration: property,
      });
  }
  return members.size ? members : undefined;
}

function isLocalStyleTuple(tuple: ts.Node): tuple is ts.ArrayLiteralExpression {
  if (!ts.isArrayLiteralExpression(tuple)) return false;
  const holder = outerTransparent(tuple);
  return Boolean(
    isConstStyleBinding(holder.parent, holder) &&
    ts.findAncestor(holder.parent, ts.isFunctionLike) &&
    tuple.elements.every((item) => !ts.isSpreadElement(item) && !ts.isOmittedExpression(item))
  );
}

function collectLocalStyleTuple(tuple: ts.Node, scope: CollectorScope): ValueBinding[] | undefined {
  if (!isLocalStyleTuple(tuple)) return undefined;
  const handles: ValueBinding[] = [];
  for (const source of tuple.elements) {
    const expression = unwrapTransparent(source);
    const binding = resolveBinding(source, scope);
    const origin = isCanonicalStyleHandle(expression, scope)
      ? styleHandleOrigin(expression)
      : ts.isIdentifier(expression)
        ? binding.styleHandleOrigin
        : undefined;
    if (origin) handles.push({ ...binding, styleHandleOrigin: origin });
  }
  return handles.length ? handles : undefined;
}

function styleHandleOrigin(node: ts.Node): string {
  // The same relative module can be parsed again while resolving its exports.
  return node.getSourceFile().fileName + ':' + node.pos;
}

function decorationStyleUsage(
  styleHandleUsage: Map<string, StyleHandleUsage>,
  origin: string
): StyleHandleUsage {
  const previous = styleHandleUsage.get(origin);
  if (previous) return previous;
  const usage: StyleHandleUsage = {
    tokens: new Set(),
    declarationSeen: false,
    targeted: false,
    unclassified: false,
  };
  styleHandleUsage.set(origin, usage);
  return usage;
}

function recordStyleHandleUse(
  binding: ValueBinding | undefined,
  expression: ts.Node | null,
  scope: CollectorScope,
  tokens: Set<string>,
  inventory: WalkInventory,
  tuple = false
): void {
  if (!binding?.styleHandleOrigin || !inventory.styleHandleUsage) return;
  const usage = decorationStyleUsage(inventory.styleHandleUsage, binding.styleHandleOrigin);
  for (const token of binding.strings.flatMap(splitTokens)) {
    tokens.add(token);
    usage.tokens.add(token);
  }
  if (expression && isOwnedDecorationStyleArgument(expression, scope, tuple)) usage.targeted = true;
  else usage.unclassified = true;
}

function observeStyleHandleReference(
  node: ts.Identifier,
  scope: CollectorScope,
  tokens: Set<string>,
  inventory: WalkInventory
): void {
  const binding = findDeclaringScope(scope, node.text)?.bindings.get(node.text);
  if (
    (!binding?.styleHandleOrigin && !binding?.styleMembers && !binding?.styleTuple) ||
    ts.isTypeNode(node.parent) ||
    ts.isImportSpecifier(node.parent) ||
    ts.isNamespaceImport(node.parent) ||
    ts.isExportSpecifier(node.parent) ||
    ((ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent)) &&
      node.parent.name === node)
  )
    return;
  const expression = outerTransparent(node);
  const parent = expression.parent;
  if (binding.styleTuple) {
    for (const value of binding.styleTuple)
      recordStyleHandleUse(value, expression, scope, tokens, inventory, true);
    return;
  }
  if (binding.styleMembers) {
    const access =
      ts.isPropertyAccessExpression(parent) && parent.expression === expression
        ? { property: parent.name.text, node: parent }
        : ts.isElementAccessExpression(parent) &&
            parent.expression === expression &&
            ts.isStringLiteralLike(parent.argumentExpression)
          ? { property: parent.argumentExpression.text, node: parent }
          : undefined;
    if (access !== undefined) {
      const member = binding.styleMembers.get(access.property);
      const proven =
        !member?.styleMemberDeclaration ||
        scope.sourceSummary?.isSourceMemberReference(access.node, member.styleMemberDeclaration);
      recordStyleHandleUse(
        member,
        proven ? outerTransparent(access.node) : null,
        scope,
        tokens,
        inventory
      );
    } else
      for (const value of binding.styleMembers.values())
        recordStyleHandleUse(value, null, scope, tokens, inventory);
    return;
  }
  if (
    !isConstStyleBinding(parent, expression) &&
    !isLocalStyleTuple(parent) &&
    !(ts.isShorthandPropertyAssignment(parent) && isLocalStyleMember(parent, scope))
  )
    recordStyleHandleUse(binding, expression, scope, tokens, inventory);
}

function isFeedbackStyleUseCall(node: ts.CallExpression): boolean {
  if (!memberIs(node.expression, 'use')) return false;
  const style = memberOwner(node.expression);
  if (!style || !memberIs(style, 'style')) return false;
  const feedback = memberOwner(style);
  return Boolean(feedback && memberIs(feedback, 'feedback'));
}

function isFeedbackStyleTwCall(node: ts.Node): boolean {
  return Boolean(
    ts.findAncestor(
      node,
      (ancestor) => ts.isCallExpression(ancestor) && isFeedbackStyleUseCall(ancestor)
    )
  );
}

function recordRootTokens(
  inventory: WalkInventory,
  node: ts.Node,
  tokens: Iterable<string>,
  context: RootStyleTokenOccurrence['context']
): void {
  const sourceFile = node.getSourceFile();
  const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  for (const token of tokens)
    inventory.occurrences.push(
      Object.freeze({
        token,
        path: inventory.sourcePath,
        line: position.line + 1,
        column: position.character + 1,
        context,
      })
    );
}

function ruleProperty(rule: ts.CallExpression, name: string): ts.Expression | undefined {
  const config = rule.arguments[0];
  if (!config || !ts.isObjectLiteralExpression(config)) return undefined;
  const property = config.properties.find(
    (prop) => ts.isPropertyAssignment(prop) && getPropertyName(prop.name) === name
  );
  return property && ts.isPropertyAssignment(property) ? property.initializer : undefined;
}

function isInsideRuleCall(node: ts.Node): boolean {
  return Boolean(
    ts.findAncestor(
      node,
      (ancestor) => ts.isCallExpression(ancestor) && memberIs(ancestor.expression, 'rule')
    )
  );
}

function createsScope(node: ts.Node): boolean {
  return (
    ts.isSourceFile(node) ||
    ts.isBlock(node) ||
    ts.isModuleBlock(node) ||
    ts.isCaseBlock(node) ||
    ts.isCatchClause(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    // A loop initializer binds in the loop's own scope, so a name it shadows
    // must not answer for the body.
    isLoopStatement(node)
  );
}

/** The declarations a loop initializer introduces, if it declares anything. */
function loopInitializerDeclarations(node: ts.Node): readonly ts.VariableDeclaration[] {
  const initializer = isLoopStatement(node) ? node.initializer : undefined;
  return initializer && ts.isVariableDeclarationList(initializer) ? initializer.declarations : [];
}

function hasStatements(node: ts.Node): node is ts.SourceFile | ts.Block | ts.ModuleBlock {
  return ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node);
}

function registerDeclaration(
  decl: ts.VariableDeclaration,
  scope: CollectorScope,
  exposures: ExposureMap | undefined
): void {
  if (!decl.initializer) {
    if (isVarList(decl.parent) && ts.isIdentifier(decl.name) && scope.bindings.has(decl.name.text))
      return;
    shadowBindingPattern(scope, decl.name);
    return;
  }
  const value = resolveBinding(decl.initializer, scope);
  const initializer = unwrapTransparent(decl.initializer);
  const styleMembers = isConstStyleBinding(decl, decl.initializer)
    ? collectLocalStyleMembers(initializer, scope)
    : undefined;
  const styleTuple = collectLocalStyleTuple(initializer, scope);
  const origin = isConstStyleBinding(decl, decl.initializer)
    ? isCanonicalStyleHandle(initializer, scope)
      ? styleHandleOrigin(initializer)
      : ts.isIdentifier(initializer)
        ? value.styleHandleOrigin
        : undefined
    : undefined;
  const targetDeclaration = isConstStyleBinding(decl, decl.initializer)
    ? ts.isCallExpression(initializer) &&
      feedbackStyleReceiver(initializer.expression, 'declareDecoration')
      ? decl
      : ts.isIdentifier(initializer)
        ? value.decorationTargetDeclaration
        : undefined
    : undefined;
  registerValueBinding(
    decl.name,
    origin ||
      value.styleHandleOrigin ||
      targetDeclaration ||
      value.decorationTargetDeclaration ||
      styleMembers ||
      styleTuple
      ? {
          ...value,
          styleHandleOrigin: origin,
          decorationTargetDeclaration: targetDeclaration,
          ...(styleMembers && { styleMembers }),
          ...(styleTuple && { styleTuple }),
        }
      : value,
    scope,
    exposures,
    decl
  );
}

function registerValueBinding(
  name: ts.BindingName,
  binding: ValueBinding,
  scope: CollectorScope,
  exposures: ExposureMap | undefined,
  bindingNode: ts.VariableDeclaration | ts.ParameterDeclaration
): void {
  if (ts.isIdentifier(name)) {
    const local: ValueBinding = { ...binding, importedBinding: false, bindingNode };
    // `const alias = controls` names the one object the container binding holds.
    // A member write through either name has to move the member the other reads,
    // so the two bindings share one member map. The spread above copies an
    // existing map by reference already; when the container has none yet, create
    // one and hand it to both so a later `alias.ready = …` is visible as
    // `controls.ready` (and vice versa) instead of landing on a private copy.
    if (
      bindingNode.initializer &&
      ts.isIdentifier(unwrapTransparent(bindingNode.initializer)) &&
      binding.semanticMap == null &&
      local.semanticMap == null
    ) {
      const shared: SemanticMap = new Map();
      binding.semanticMap = shared;
      local.semanticMap = shared;
    }
    rememberLocalContainerSemantics(local);
    scope.bindings.set(name.text, applyExposure(name.text, local, scope, exposures));
    return;
  }

  const destructuredValue = binding;
  if (ts.isArrayBindingPattern(name) || ts.isObjectBindingPattern(name)) {
    const graph = destructuredValue.tokenGraph;
    shadowBindingPattern(scope, name);
    bindTokenLoopPattern(name, graph, scope, bindingNode.initializer ?? bindingNode.name);
  }

  if (ts.isArrayBindingPattern(name)) {
    const semanticMap = destructuredValue.semanticMap;
    if (!semanticMap) return;

    name.elements.forEach((element, index) => {
      if (ts.isOmittedExpression(element) || !ts.isIdentifier(element.name)) return;
      const semantics = memberSemantics(semanticMap.get(String(index)));
      if (semantics.length > 0)
        scope.bindings.set(element.name.text, {
          ...lookup(element.name.text, scope),
          ...asSemanticValue(semantics[0]),
          alternatives: semantics.slice(1),
        });
    });
    return;
  }

  if (ts.isObjectBindingPattern(name)) {
    const semanticMap = destructuredValue.semanticMap;
    if (!semanticMap) return;

    for (const element of name.elements) {
      if (!ts.isIdentifier(element.name)) continue;
      const propertyName = element.propertyName
        ? getPropertyName(element.propertyName)
        : element.name.text;
      if (!propertyName) continue;

      const semantics = memberSemantics(semanticMap.get(propertyName));
      if (semantics.length > 0)
        scope.bindings.set(element.name.text, {
          ...lookup(element.name.text, scope),
          ...asSemanticValue(semantics[0]),
          alternatives: semantics.slice(1),
        });
    }
  }
}

function loopMemberExpression(value: ts.Expression, key: string): ts.Expression | null {
  const inner = unwrapTransparent(value);
  if (ts.isArrayLiteralExpression(inner)) {
    const index = Number(key);
    return Number.isInteger(index) && index >= 0 ? (inner.elements[index] ?? null) : null;
  }
  if (!ts.isObjectLiteralExpression(inner)) return null;
  for (const property of inner.properties) {
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === key)
      return property.name;
    if (
      ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
      property.name.text === key
    )
      return property.initializer;
  }
  return null;
}

function joinLoopBindings(
  expressions: readonly (ts.Expression | null | undefined)[],
  scope: CollectorScope
): ValueBinding {
  const bindings = expressions
    .filter((expression): expression is ts.Expression => Boolean(expression))
    .map((expression) => resolveBinding(expression, scope));
  if (bindings.length === 0) return emptyValue();
  const strings = [...new Set(bindings.flatMap((binding) => binding.strings))];
  const semantics = [
    ...new Set(
      bindings
        .flatMap((binding) => [binding.semantic, ...(binding.alternatives ?? [])])
        .filter((entry): entry is string => Boolean(entry))
    ),
  ];
  const sourceValues = [...new Set(bindings.flatMap(sourceValueCandidates))];
  return {
    ...bindings[0],
    strings,
    single:
      strings.length === 1 &&
      bindings.every((value) => !value.unknownAlternative && value.single != null)
        ? strings[0]
        : null,
    tokenGraph: tokenUnion(bindings.map((value) => value.tokenGraph)),
    ...(semantics.length > 0 ? { semantic: semantics[0], alternatives: semantics.slice(1) } : {}),
    ...(sourceValues.length > 0 ? { sourceValue: sourceValues[0], sourceValues } : {}),
  };
}

function registerLoopDeclaration(
  decl: ts.VariableDeclaration,
  scope: CollectorScope,
  exposures: ExposureMap,
  elements: readonly ts.Expression[],
  lookupScope: CollectorScope = scope
): void {
  const assign = (name: ts.BindingName, expressions: readonly ts.Expression[]): void => {
    if (!ts.isIdentifier(name)) return;
    const binding = joinLoopBindings(expressions, lookupScope);
    const local: ValueBinding = {
      ...binding,
      importedBinding: false,
      bindingNode: decl,
      iterationRow: elements.length === 1 ? elements[0] : undefined,
    };
    scope.bindings.set(name.text, applyExposure(name.text, local, scope, exposures));
  };
  if (ts.isIdentifier(decl.name)) {
    assign(decl.name, elements);
    return;
  }
  if (ts.isArrayBindingPattern(decl.name)) {
    decl.name.elements.forEach((element, index) => {
      if (ts.isOmittedExpression(element) || !ts.isIdentifier(element.name)) return;
      assign(
        element.name,
        elements
          .map((value) => loopMemberExpression(value, String(index)))
          .filter((entry): entry is ts.Expression => Boolean(entry))
      );
    });
    return;
  }
  if (ts.isObjectBindingPattern(decl.name)) {
    for (const element of decl.name.elements) {
      if (!ts.isBindingElement(element) || !ts.isIdentifier(element.name)) continue;
      const property = element.propertyName ?? element.name;
      const key =
        ts.isIdentifier(property) || ts.isStringLiteralLike(property) ? property.text : null;
      if (key !== null)
        assign(
          element.name,
          elements
            .map((value) => loopMemberExpression(value, key))
            .filter((entry): entry is ts.Expression => Boolean(entry))
        );
    }
  }
}

function sourceStateSemantic(state: HookSourceState): string | null {
  // Focus state handles keep a capture name (`__stateName`) distinct from the
  // Web semantic (`__stateSemantic`). Prefer that source metadata; authored
  // `def.state` declarations have no separate semantic and retain the name.
  // In particular, `constructor` is a state name, not Object.prototype.constructor.
  const semantic = String(state.semantic ?? state.declaredName);
  const native = officialEntry(OFFICIAL_NATIVE_VARIANTS, semantic);
  if (native) return native;
  if (state.semantic === undefined) {
    if (state.variant === 'fromInteraction')
      return officialEntry(INTERACTION_STATE_SEMANTICS, state.declaredName);
    if (state.variant === 'fromAccessibility')
      return officialEntry(ACCESSIBILITY_STATE_SEMANTICS, state.declaredName);
  }
  const attribute = exposedDataAttributeName(semantic);
  return attribute ? `data-[${attribute}]` : null;
}

function sourceValueSemantics(value: HookSourceValue | null | undefined): SemanticMap | null {
  if (!value || value.kind === 'unknown') return null;
  if (value.kind === 'state') {
    const semantic = sourceStateSemantic(value.state);
    return semantic ? new Map<string, SemanticEntry>([['__state', semantic]]) : null;
  }
  if (value.kind === 'callable') return null;
  if (value.kind === 'result') {
    // 0.3 hooks expose state handles under `.stateHandles` (not flattened onto
    // the result). 0.4 `@proto.ui/core/authoring` hooks define states via
    // `def.state.define(...)` (`variant === 'define'`) and return handles
    // directly on the hook result object.
    let hasAuthoringState = false;
    for (const state of value.stateHandles.values()) {
      if (state.variant === 'define') {
        hasAuthoringState = true;
        break;
      }
    }
    if (!hasAuthoringState) return null;
    const map: SemanticMap = new Map();
    for (const [name, state] of value.stateHandles) {
      const semantic = sourceStateSemantic(state);
      if (semantic) map.set(name, semantic);
    }
    return map.size > 0 ? map : null;
  }
  const map: SemanticMap = new Map();
  for (const [name, member] of value.members) {
    const nested = sourceValueSemantics(member);
    const state = nested?.get('__state');
    if (state !== undefined) map.set(name, state);
  }
  const stateHandles = value.members.get('stateHandles');
  if (stateHandles?.kind === 'object') {
    let hasAuthoringState = false;
    for (const member of stateHandles.members.values()) {
      if (member.kind === 'state' && member.state.variant === 'define') {
        hasAuthoringState = true;
        break;
      }
    }
    if (hasAuthoringState) {
      for (const [name, member] of stateHandles.members) {
        if (map.has(name) || member.kind !== 'state') continue;
        const semantic = sourceStateSemantic(member.state);
        if (semantic) map.set(name, semantic);
      }
    }
  }
  return map;
}

/** Whether a summary value carries an admitted authored hook identity. */
function hasSourceHookProvenance(value: HookSourceValue | null | undefined): boolean {
  if (!value || value.kind === 'unknown') return false;
  if (value.kind === 'state' || value.kind === 'result' || value.kind === 'callable') return true;
  for (const member of value.members.values()) {
    if (hasSourceHookProvenance(member)) return true;
  }
  return false;
}

/** The source candidates a value may hold after a conditional/reassignment. */
function sourceValueCandidates(
  value: Pick<ValueBinding, 'sourceValue' | 'sourceValues'> | null | undefined
): HookSourceValue[] {
  if (!value) return [];
  const values = value.sourceValues ?? (value.sourceValue ? [value.sourceValue] : []);
  return [...new Set(values)];
}

function containsSourceReference(
  value: HookSourceValue,
  target: HookSourceValue,
  seen = new Set<HookSourceValue>()
): boolean {
  if (value === target) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  if (value.kind === 'object') {
    for (const member of value.members.values()) {
      if (containsSourceReference(member, target, seen)) return true;
    }
  } else if (value.kind === 'result') {
    if (value.handle && containsSourceReference(value.handle, target, seen)) return true;
    for (const child of value.children.values()) {
      if (containsSourceReference(child, target, seen)) return true;
    }
  } else if (value.kind === 'callable') {
    return containsSourceReference(value.result, target, seen);
  }
  return false;
}

function replaceSourceReference(
  value: HookSourceValue,
  target: HookSourceValue,
  replacement: HookSourceValue,
  rewritten = new Map<HookSourceValue, { value: HookSourceValue; changed: boolean }>(),
  replacements?: ReadonlyMap<HookSourceValue, HookSourceValue>
): { value: HookSourceValue; changed: boolean } {
  const direct = replacements?.get(value) ?? (value === target ? replacement : undefined);
  if (direct !== undefined) return { value: direct, changed: true };
  if (!value || value.kind === 'unknown') return { value, changed: false };
  const existing = rewritten.get(value);
  if (existing) return existing;
  const result = { value, changed: false };
  rewritten.set(value, result);
  if (value.kind === 'object') {
    let changed = false;
    const members = new Map<string, HookSourceValue>();
    for (const [key, member] of value.members) {
      const next = replaceSourceReference(member, target, replacement, rewritten, replacements);
      members.set(key, next.value);
      changed ||= next.changed;
    }
    if (changed) {
      result.value = { ...value, members };
      result.changed = true;
    }
    return result;
  }
  if (value.kind === 'result') {
    const handle = value.handle
      ? replaceSourceReference(value.handle, target, replacement, rewritten, replacements)
      : { value: undefined, changed: false };
    const children = new Map<string, HookSourceValue>();
    let changed = handle.changed;
    for (const [key, child] of value.children) {
      const next = replaceSourceReference(child, target, replacement, rewritten, replacements);
      children.set(key, next.value);
      changed ||= next.changed;
    }
    if (changed) {
      result.value = {
        ...value,
        ...(handle.value ? { handle: handle.value } : {}),
        children,
      };
      result.changed = true;
    }
    return result;
  }
  return result;
}

function propagateSourceReference(
  scope: CollectorScope,
  target: HookSourceValue,
  replacement: HookSourceValue,
  uncertain = false,
  replacements?: ReadonlyMap<HookSourceValue, HookSourceValue>
): void {
  if (replacements) {
    for (const [before, after] of replacements) scope.versions.record(before, after, uncertain);
  } else {
    scope.versions.record(target, replacement, uncertain);
  }
  const rewritten = new Map<HookSourceValue, { value: HookSourceValue; changed: boolean }>();
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    for (const binding of current.bindings.values()) {
      const candidates = sourceValueCandidates(binding);
      if (candidates.length === 0) continue;
      const replaced = candidates.map(
        (candidate) =>
          replaceSourceReference(candidate, target, replacement, rewritten, replacements).value
      );
      if (!replaced.some((candidate, index) => candidate !== candidates[index])) continue;
      const next = uncertain ? [...new Set([...replaced, ...candidates])] : replaced;
      binding.sourceValue = next[0];
      if (next.length > 1 || binding.sourceValues) binding.sourceValues = next;
    }
  }
  // A write to a nested object rewrites the ancestors that hold it, so the
  // graph a container holds is a newer version of the graph it replaced.
  // Recording the ancestors keeps a later resolution of one of them - a
  // producer call that hands the same container out again - from reaching the
  // graph that was written to.
  for (const [before, result] of rewritten) {
    if (!result.changed || before === result.value) continue;
    scope.versions.record(before, result.value, uncertain);
  }
}

function mergeSourceSemantics(values: readonly HookSourceValue[]): SemanticMap {
  const merged: SemanticMap = new Map();
  for (const value of values) {
    const semantics = sourceValueSemantics(value);
    if (!semantics) continue;
    for (const [key, semantic] of semantics) {
      const candidates = Array.isArray(semantic) ? semantic : [semantic];
      const previous = merged.get(key);
      const all = [
        ...(previous ? (Array.isArray(previous) ? previous : [previous]) : []),
        ...candidates,
      ];
      const unique = [...new Set(all.filter(Boolean))];
      if (unique.length === 1) merged.set(key, unique[0]);
      else if (unique.length > 1) merged.set(key, unique);
    }
  }
  return merged;
}

/**
 * The selector map of a binding is per binding, so the members a call
 * replaced move there as well as in the source graph.
 */
function applyCallSemantics(
  scope: CollectorScope,
  previous: Extract<HookSourceValue, { kind: 'object' }>,
  next: HookSourceValue,
  copied: readonly HookSourceValue[],
  proven: boolean,
  uncertain: boolean
): void {
  const keys = proven
    ? [
        ...new Set(
          copied.flatMap((source) => (source.kind === 'object' ? [...source.members.keys()] : []))
        ),
      ]
    : [...previous.members.keys()];
  const semantics = mergeSourceSemantics([next]);
  for (let owner: CollectorScope | null = scope; owner; owner = owner.parent) {
    for (const held of owner.bindings.values()) {
      if (held.sourceValue !== next) continue;
      if (!held.semanticMap) continue;
      for (const key of keys) {
        if (!proven) {
          held.semanticMap.delete(key);
          continue;
        }
        const written = memberSemantics(semantics.get(key));
        if (written.length === 0) {
          held.semanticMap.delete(key);
          continue;
        }
        const before = memberSemantics(held.semanticMap.get(key));
        const kept = uncertain ? before.filter((entry) => !written.includes(entry)) : [];
        held.semanticMap.set(key, [...written, ...kept]);
      }
    }
  }
}

/**
 * The scope that holds a source graph, so a write inside a callback is not
 * ordered against a read outside it. The outermost scope that holds the graph
 * is the one that decides, the same way the container owner does: an alias
 * inside a callback does not make the write ordered against an outer read.
 */
function scopeOwningGraph(graph: HookSourceValue, scope: CollectorScope): CollectorScope | null {
  let owning: CollectorScope | null = null;
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    for (const held of current.bindings.values()) {
      if (sourceValueCandidates(held).includes(graph)) owning = current;
    }
  }
  return owning;
}

/**
 * The source-backed containers an argument may denote.
 *
 * A name answers from its binding, and a member of a name that holds no
 * proven source value cannot be one either. Resolving the expression instead
 * would expand the scope into one environment per candidate, for every call
 * argument.
 */
function containerArgumentValues(argument: ts.Node, scope: CollectorScope): HookSourceValue[] {
  const inner = unwrapTransparent(argument);
  if (ts.isIdentifier(inner)) {
    return sourceValueCandidates(lookup(inner.text, scope)).filter(
      (value) => value.kind === 'object'
    );
  }
  const owner = memberOwner(inner);
  const unwrappedOwner = owner ? unwrapTransparent(owner) : null;
  if (unwrappedOwner && ts.isIdentifier(unwrappedOwner)) {
    const candidates = sourceValueCandidates(lookup(unwrappedOwner.text, scope));
    if (candidates.length === 0) return [];
    // A member of a proven object graph is read from that graph, so the scope
    // does not have to be expanded into one environment per candidate.
    const key = memberName(inner);
    if (key !== null && candidates.every((value) => value.kind === 'object')) {
      const members = candidates.map((value) =>
        value.kind === 'object' ? value.members.get(key) : undefined
      );
      return [
        ...new Set(members.filter((member): member is HookSourceValue => member !== undefined)),
      ];
    }
  }
  return sourceValueCandidates(resolveExpression(inner, scope)).filter(
    (value) => value.kind === 'object'
  );
}

/**
 * The source-backed containers a call's receiver denotes.
 *
 * A method call may write to the object it is called on, so the receiver is a
 * container the call may mutate even when the call takes no argument at all.
 * A call whose callee is a bare name has no receiver: nothing is handed to it
 * but its arguments.
 */
function receiverContainerValues(
  node: ts.CallExpression,
  scope: CollectorScope
): HookSourceValue[] {
  const callee = unwrapTransparent(node.expression);
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return [];
  return containerArgumentValues(callee.expression, scope);
}

function hasMutableSourceContainer(values: readonly (HookSourceValue | undefined)[]): boolean {
  for (const value of values) {
    if (value?.kind === 'object') return true;
  }
  return false;
}

/**
 * The source graph a copy reads from, when the expression denotes exactly
 * one proven graph. A source with an unproved alternative copies a different
 * member set on the other branch, so nothing about the copy is proven.
 */
function copySourceValue(argument: ts.Node, scope: CollectorScope): HookSourceValue | undefined {
  const inner = unwrapTransparent(argument);
  // A name answers from its binding, which holds the graph the name denotes.
  if (ts.isIdentifier(inner)) {
    const values = sourceValueCandidates(lookup(inner.text, scope));
    if (values.length !== 1) return undefined;
    const value = values[0];
    if (value.kind !== 'object') return undefined;
    return sourceMembersProven(value) ? value : undefined;
  }
  const source = sourceSummaryValue(inner, scope);
  if (!source) return undefined;
  const values = source.resolvedValues ?? [source.resolved.value];
  if (values.length !== 1) return undefined;
  const value = values[0];
  if (value.kind !== 'object') return undefined;
  return sourceMembersProven(value) ? value : undefined;
}

/**
 * Whether a call's callee denotes a proven read-only accessor.
 *
 * A proven accessor reads the result it is called on and never writes to it,
 * so the call does not withdraw the proof the receiver's members carry. The
 * proof is the callee itself, not the value the call returns: a state read
 * with a dynamic key returns a value the summary cannot name, while the
 * accessor still reads.
 *
 * The member is read from the graph the receiver holds now, not from the
 * projection the producer declared. A member write replaces the member in the
 * graph the container holds, and a producer hands the same container to every
 * call, so a later call reaches the member the container holds then. Reading
 * the declared projection instead would certify a receiver whose member a
 * write may already have replaced.
 *
 * Every graph the receiver may denote must carry such an accessor. The
 * receiver may be one of several values - a name that holds one object on one
 * branch and another on the other - and the runtime picks the branch it
 * takes, so a callee that may be a mutator on one of them writes to the
 * receiver on that branch. Reading only the primary resolution would certify
 * a receiver the runtime may have written to.
 *
 * The result's `getState` accessor is the one callable the summary proves,
 * and it reads the result it is called on without ever writing to it. A
 * method whose name merely looks read-only proves nothing about what it does
 * to its receiver, so nothing is exempt by its spelling, and a callable that
 * is not an admitted accessor proves nothing either.
 *
 * The receiver is captured before the arguments are walked, so the proof is
 * the one the receiver carried when the call was reached: a later argument
 * that rebinds a name cannot change what the callee denoted.
 *
 * Every version the receiver may hold is read, not only the newest one. A
 * write that may not have run leaves the graph it replaced in place, so the
 * container may still hold a member the newest version replaced.
 */
function provenAccessorCallee(
  node: ts.CallExpression,
  scope: CollectorScope,
  receiver: readonly HookSourceValue[]
): boolean {
  const callee = unwrapTransparent(node.expression);
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false;
  const key = memberName(callee);
  if (key === null || !receiver || receiver.length === 0) return false;
  // Every version the receiver may hold is required, and the versions of
  // several candidates are the same container, so they are counted once.
  const versions = new Set<HookSourceValue>();
  for (const held of receiver) {
    for (const version of scope.versions.versions(held)) versions.add(version);
  }
  if (versions.size === 0) return false;
  return [...versions].every((current) => {
    if (!current || current.kind !== 'object') return false;
    const member = current.members.get(key);
    if (!member || member.kind !== 'callable') return false;
    return member.operation === 'getState';
  });
}

/**
 * Withdraw reachable mutable containers without following immutable State or
 * callable captures. Identity-based visitation preserves distinct twins and
 * handles shared children without writing them twice within this graph. Each
 * reachability class is one batch, with no intermediate conditional parents.
 */
function invalidateUnknownCallGraphs(
  scope: CollectorScope,
  requests: readonly { value: HookSourceValue; uncertain: boolean }[]
): void {
  const collect = (
    uncertain: boolean,
    seen: Set<HookSourceValue>,
    skip?: ReadonlySet<HookSourceValue>
  ): Map<Extract<HookSourceValue, { kind: 'object' }>, HookSourceValue> => {
    const replacements = new Map<Extract<HookSourceValue, { kind: 'object' }>, HookSourceValue>();
    const visit = (current: HookSourceValue | undefined): void => {
      if (!current || (current.kind !== 'object' && current.kind !== 'result')) return;
      if (seen.has(current) || skip?.has(current)) return;
      seen.add(current);
      const versions = scope.versions.versions(current);
      for (const version of versions) seen.add(version);
      if (current.kind === 'result') {
        for (const version of versions) {
          if (version.kind !== 'result' || skip?.has(version)) continue;
          if (version.handle) visit(version.handle);
          for (const child of version.children.values()) visit(child);
        }
        return;
      }
      // Keep a retired reference in the batch without following its detached
      // members; only live versions describe what the call can reach.
      if (!replacements.has(current)) replacements.set(current, mutateSourceGraph(current, null));
      for (const version of versions) {
        if (version.kind !== 'object' || skip?.has(version)) continue;
        if (!replacements.has(version)) replacements.set(version, mutateSourceGraph(version, null));
        for (const member of version.members.values()) visit(member);
      }
    };
    for (const request of requests) {
      if (request.uncertain === uncertain) visit(request.value);
    }
    return replacements;
  };
  // Definite reachability wins when another candidate can also reach the same
  // container. Both maps still read only pre-call graphs.
  const definiteSeen = new Set<HookSourceValue>();
  const definite = collect(false, definiteSeen);
  const conditional = collect(true, new Set(), definiteSeen);
  const publishBatch = (
    replacements: Map<Extract<HookSourceValue, { kind: 'object' }>, HookSourceValue>,
    uncertain: boolean
  ): void => {
    const first = replacements.entries().next();
    if (first.done) return;
    propagateSourceReference(scope, first.value[0], first.value[1], uncertain, replacements);
    for (const [previous, next] of replacements) {
      applyCallSemantics(scope, previous, next, [], false, uncertain);
    }
  };
  // Definite writes advance the graphs a possible write retained, without
  // discarding the unknown alternative from that possible write.
  publishBatch(conditional, true);
  publishBatch(definite, false);
}

/**
 * Withdraw the proof the members of a call's receiver carry.
 *
 * A method call may replace any member of the object it is called on, so the
 * container keeps no proof of the members it holds. The container is the one
 * the receiver denoted when it was evaluated, and the write lands on the
 * version that container holds now.
 */
function invalidateReceiverSource(
  node: ts.CallExpression,
  scope: CollectorScope,
  receiver: readonly HookSourceValue[],
  readsOnly: boolean,
  live: ReadonlySet<HookSourceValue>,
  mutation: HookSourceCallMutation,
  unknownCallValues: Array<{ value: HookSourceValue; uncertain: boolean }>
): void {
  if (receiver.length === 0) return;
  // A call the summary proves reads its receiver does not write to it. The
  // proof is the callee: a hook accessor such as `getState`, `getAsHook` or
  // `getAsHookHandle` reads the result it is called on. What the call returns
  // is not part of that proof, because a state read with a dynamic key
  // returns a value the summary cannot name while the accessor still reads.
  // A method whose name merely looks read-only proves nothing about what it
  // does to its receiver, so no call is exempt by its spelling.
  if (readsOnly) return;
  // A member write replaced the graph the container holds without replacing
  // the container, so the mutation lands on the version this identity holds
  // now - not on another candidate's version. Every version the container may
  // hold is withdrawn, because a write that may not have run leaves the graph
  // it replaced in place. The versions are the ones the call found: they are
  // read before any container of the call is written.
  // The versions of one container are that container, so the call wrote to all
  // of them; the candidates of different containers are written one at a time,
  // so the others keep the members they held.
  const first = receiver[0];
  const oneContainer =
    first !== undefined &&
    receiver.every((candidate) => candidate && scope.versions.sameContainer(candidate, first));
  for (const current of live) {
    if (!current || current.kind !== 'object') continue;
    const owning = scopeOwningGraph(current, scope);
    const uncertain =
      // Only one of several containers is written, so the others keep the
      // members they held.
      !oneContainer ||
      isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
      isDeferredWrite(node, enclosingFunction(owning?.node ?? null));
    if (mutation.kind === 'unknown') {
      unknownCallValues.push({ value: current, uncertain });
      continue;
    }
    const next = mutateSourceGraph(current, null);
    propagateSourceReference(scope, current, next, uncertain);
    applyCallSemantics(scope, current, next, [], false, uncertain);
  }
}

/**
 * A call may write to the containers it receives, so the cached provenance of
 * a source-backed container is only sound while no member it holds has been
 * replaced.
 *
 * A known mutating call is tracked when every member it copies is proven. Any
 * other call keeps no proof of the members the containers it received hold,
 * or of mutable containers reachable through them, because it may have
 * replaced any of them.
 */
function applyCallSourceMutation(
  node: ts.CallExpression,
  scope: CollectorScope,
  captured: readonly CapturedCallArgument[],
  receiver: readonly HookSourceValue[],
  readsOnly: boolean,
  mutation: HookSourceCallMutation,
  authoredProducer: boolean
): void {
  if (captured.length === 0 && receiver.length === 0) return;
  // An authored asHook producer never receives the arguments of its call:
  // the runtime evaluates them for their effects and then invokes the
  // producer's setup with the definition handle alone
  // (packages/core/src/prototype.ts, `proto.setup(def)` for the asHook kind),
  // and the summary only recognizes `defineAsHook` declarations as producers.
  // The producer therefore cannot write to a container it was passed, so the
  // call does not withdraw it here.
  if (authoredProducer) return;
  const unknownCallValues: Array<{ value: HookSourceValue; uncertain: boolean }> = [];
  // The receiver is evaluated before the arguments, so the container it
  // denoted is the one the call wrote to before it looked at an argument.
  // Every version a container the call received may hold is read before any
  // of them is written: a write can leave the container holding a new graph,
  // and the versions the call wrote to are the ones the call found. Reading
  // them per container as the call goes would let the write to one container
  // add versions to the container the next lookup reads, and the call would
  // write to graphs the call never received.
  const receiverLive = new Set<HookSourceValue>();
  if (!readsOnly) {
    for (const previous of receiver) {
      if (!previous || previous.kind !== 'object') continue;
      for (const version of scope.versions.versions(previous)) receiverLive.add(version);
    }
  }
  const capturedLive = captured.map((entry) => {
    const live = new Set<HookSourceValue>();
    for (const previous of entry.values) {
      if (!previous || previous.kind !== 'object') continue;
      for (const version of scope.versions.versions(previous)) live.add(version);
    }
    // The versions of one container are that container, so the call wrote to
    // all of them; the candidates of different containers are written one at
    // a time, so the others keep the members they held. The candidates are
    // read before any container of the call is written.
    const first = entry.values[0];
    const oneContainer =
      first !== undefined &&
      entry.values.every(
        (candidate) => candidate && scope.versions.sameContainer(candidate, first)
      );
    return { live, oneContainer };
  });
  invalidateReceiverSource(
    node,
    scope,
    receiver,
    readsOnly,
    receiverLive,
    mutation,
    unknownCallValues
  );
  const copied: HookSourceValue[] = [];
  let proven = false;
  if (mutation.kind === 'copy') {
    const sources = mutation.sources
      .map((index) => captured[index])
      .filter((entry): entry is CapturedCallArgument => Boolean(entry));
    // A copy with no source changes nothing, so the container keeps its proof.
    if (sources.length === 0) return;
    proven = true;
    for (const argument of sources) {
      // The source is read when the call runs, so it advances to the version
      // it holds then and not to the snapshot taken while it was evaluated.
      const value = argument.source ? scope.versions.latest(argument.source) : undefined;
      // Members that come from more than one producer name no single
      // producer, so the copy is not proven.
      if (!value || !sourceMembersProven(value) || !sourceMembersOneProducer(value)) {
        proven = false;
        break;
      }
      copied.push(value);
    }
  }
  const targets =
    mutation.kind === 'copy'
      ? [captured[mutation.target]].filter((entry): entry is CapturedCallArgument => Boolean(entry))
      : captured;
  const targetLive =
    mutation.kind === 'copy'
      ? capturedLive[mutation.target]
        ? [capturedLive[mutation.target]]
        : []
      : capturedLive;
  for (const [index] of targets.entries()) {
    // A member write replaced the graph the container holds without replacing
    // the container, so the mutation lands on the version this identity holds
    // now - not on another candidate's version. Every version the container may
    // hold is withdrawn, because a write that may not have run leaves the graph
    // it replaced in place.
    const oneContainer = targetLive[index]?.oneContainer ?? false;
    for (const current of targetLive[index]?.live ?? []) {
      if (!current || current.kind !== 'object') continue;
      const owning = scopeOwningGraph(current, scope);
      const uncertain =
        // Only one of several targets is written, so the others keep the
        // members they held.
        !oneContainer ||
        isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
        isDeferredWrite(node, enclosingFunction(owning?.node ?? null));
      if (mutation.kind === 'unknown') {
        unknownCallValues.push({ value: current, uncertain });
        continue;
      }
      // Object.assign only replaces outer members, even when its sources are
      // unproven; it cannot mutate a previously captured nested container.
      const next = proven ? mutateSourceGraph(current, copied) : mutateSourceGraph(current, null);
      propagateSourceReference(scope, current, next, uncertain);
      applyCallSemantics(scope, current, next, copied, proven, uncertain);
    }
  }
  if (mutation.kind === 'unknown') invalidateUnknownCallGraphs(scope, unknownCallValues);
}

function sourceSummaryValue(node: ts.Node, scope: CollectorScope): SourceSummaryResult | null {
  const summary = scope.sourceSummary;
  if (!summary) return null;
  if (
    !ts.isCallExpression(node) &&
    !ts.isPropertyAccessExpression(node) &&
    !ts.isElementAccessExpression(node) &&
    !ts.isObjectLiteralExpression(node)
  )
    return null;
  const value = unwrapTransparent(node);
  // A member of a producer call reads the container the producer handed out,
  // and the container holds its current graph: the member a write replaced is
  // the member the call reads. The declared projection is not what the
  // container holds now.
  if (
    (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value)) &&
    ts.isCallExpression(unwrapTransparent(value.expression))
  ) {
    const owner = resolveExpression(unwrapTransparent(value.expression), scope);
    const container = owner.sourceValue;
    const key = memberName(value);
    if (container && container.kind === 'object' && key !== null) {
      const versions = scope.versions.versions(container);
      const graphs = versions.length > 0 ? versions : [container];
      // The values are the member's values, one per graph the container may
      // hold, and not the graphs themselves: the member is what the read is
      // about, and the other members of a graph say nothing about it.
      const seen = new Set<HookSourceValue>();
      const values: HookSourceValue[] = [];
      for (const graph of graphs) {
        if (graph.kind !== 'object') continue;
        const member = graph.members.get(key);
        if (!member) {
          // A member no graph carries is an alternative of its own, so it is
          // not deduped away.
          values.push({ kind: 'unknown', reason: 'unknown member' });
          continue;
        }
        // The same member in two graphs is one member: the graphs differ in
        // other members, not in this one.
        if (seen.has(member)) continue;
        seen.add(member);
        values.push(member);
      }
      const allProven = values.length > 0 && values.every(hasSourceHookProvenance);
      return {
        resolved: { matched: true, value: values[values.length - 1] },
        resolvedValues: values,
        semanticMap: allProven ? mergeSourceSemantics(values) : null,
      };
    }
  }
  const owner = memberOwner(value);
  const unwrappedOwner = owner ? unwrapTransparent(owner) : null;
  if (unwrappedOwner && ts.isIdentifier(unwrappedOwner)) {
    const ownerBinding = lookup(unwrappedOwner.text, scope);
    if (ownerBinding?.unknownAlternative) return null;
  }
  let localBinding: ValueBinding | null = null;
  const calleeId = ts.isCallExpression(value) ? unwrapTransparent(value.expression) : null;
  if (ts.isCallExpression(value) && calleeId && ts.isIdentifier(calleeId)) {
    const name = calleeId.text;
    localBinding = lookup(name, scope);
    if (localBinding?.unknownAlternative) return null;
    // A detached callable alias (for example `const lookup = facts.getState!`)
    // is resolved through the source environment, not as a producer binding.
    // Keep the producer identity fence for every other local call so a
    // same-named shadow cannot reach an enclosing authored producer.
    if (
      localBinding?.kind &&
      !localBinding.importedBinding &&
      localBinding.sourceValue?.kind !== 'callable'
    ) {
      const bindingNode = localBinding.bindingNode;
      const sameBinding =
        bindingNode && typeof summary.isSameSourceBinding === 'function'
          ? summary.isSameSourceBinding(value, node.getSourceFile(), bindingNode)
          : false;
      if (!sameBinding) {
        return {
          resolved: { matched: true, value: { kind: 'unknown', reason: 'lexically shadowed' } },
          semanticMap: null,
        };
      }
    }
  }
  const environment = new Map<string, HookSourceValue>();
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    for (const [name, binding] of current.bindings) {
      if (environment.has(name)) continue;
      if (binding?.sourceValue) environment.set(name, binding.sourceValue);
      else if (binding?.sourceState)
        environment.set(name, { kind: 'state', state: binding.sourceState });
      else if (binding?.importedBinding || binding?.kind === 'tokenImport') continue;
      else environment.set(name, { kind: 'unknown', reason: 'lexically shadowed' });
    }
  }
  const candidateBindings: Array<{ name: string; candidates: HookSourceValue[] }> = [];
  const referenced = new Set<string>();
  const collectReferenced = (current: ts.Node): void => {
    if (ts.isIdentifier(current)) {
      const parent = current.parent;
      if (!(ts.isPropertyAccessExpression(parent) && parent.name === current))
        referenced.add(current.text);
    }
    ts.forEachChild(current, collectReferenced);
  };
  collectReferenced(node);
  const seen = new Set<string>();
  for (let current: CollectorScope | null = scope; current; current = current.parent) {
    for (const [name, binding] of current.bindings) {
      if (seen.has(name)) continue;
      seen.add(name);
      if (!referenced.has(name)) continue;
      const candidates = sourceValueCandidates(binding);
      if (candidates.length > 1) candidateBindings.push({ name, candidates });
    }
  }
  let environments: Map<string, HookSourceValue>[] = [environment];
  for (const { name, candidates } of candidateBindings) {
    environments = environments.flatMap((base) =>
      candidates.map((candidate) => {
        const next = new Map(base);
        next.set(name, candidate);
        return next;
      })
    );
  }
  const resolutions = environments.map((candidate) =>
    summary.resolve(node, node.getSourceFile(), candidate)
  );
  // A producer hands the same container to every call, so a copy that wrote
  // to it is visible to a later resolution of that producer: the resolution
  // advances to the version the container holds now.
  const matched = resolutions.find((candidate) => candidate.matched) ?? resolutions[0];
  const resolved = {
    matched: matched.matched,
    value: matched.value.kind === 'object' ? scope.versions.latest(matched.value) : matched.value,
  };
  // A container may hold several graphs: a write that may not have run left
  // the graph it replaced in place, and a producer hands the same container to
  // every call. Fan out over the versions the container may hold, before a
  // newest-version normalization drops one of them. The same container is
  // reached through several names, so a version is counted once.
  const values: HookSourceValue[] = [];
  const seenVersions = new Set<HookSourceValue>();
  for (const candidate of resolutions) {
    if (!candidate.matched) continue;
    const held =
      candidate.value.kind === 'object'
        ? scope.versions.versions(candidate.value)
        : [candidate.value];
    for (const value of held) {
      if (seenVersions.has(value)) continue;
      seenVersions.add(value);
      values.push(value);
    }
  }
  const sourceOwner = memberOwner(node);
  const ownerProven = sourceOwner
    ? hasSourceHookProvenance(summary.resolve(sourceOwner, node.getSourceFile(), environment).value)
    : false;
  const sourcePath = values.some(hasSourceHookProvenance) || ownerProven;
  if (!resolved.matched && localBinding && !localBinding.importedBinding)
    return {
      resolved: { matched: true, value: { kind: 'unknown', reason: 'local call' } },
      semanticMap: null,
    };
  if (!resolved.matched || !sourcePath) return null;
  const allProven = values.length > 0 && values.every(hasSourceHookProvenance);
  const sourceValues = values.length > 0 ? values : [resolved.value];
  return {
    resolved,
    resolvedValues: sourceValues,
    semanticMap: allProven ? mergeSourceSemantics(sourceValues) : null,
  };
}

const objectPrototypeEscapeBySource = new WeakMap<ts.SourceFile, boolean>();

function sourceHasObjectPrototypeEscape(source: ts.SourceFile): boolean {
  const cached = objectPrototypeEscapeBySource.get(source);
  if (cached !== undefined) return cached;
  let escaped = false;
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'prototype') {
      const target = unwrapTransparent(node.expression);
      if (ts.isIdentifier(target) && target.text === 'Object') {
        escaped = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  objectPrototypeEscapeBySource.set(source, escaped);
  return escaped;
}

function sourceMemberPresence(node: ts.Node, scope: CollectorScope): boolean | null {
  const value = unwrapTransparent(node);
  if (!ts.isPropertyAccessExpression(value) && !ts.isElementAccessExpression(value)) return null;
  const key = memberName(value);
  const owner = memberOwner(value);
  if (
    key === null ||
    !owner ||
    sourceHasObjectPrototypeEscape(value.getSourceFile()) ||
    key in Object.prototype
  )
    return null;
  const resolved = resolveExpression(owner, scope);
  const sources = resolved.sourceValues ?? (resolved.sourceValue ? [resolved.sourceValue] : []);
  if (sources.length === 0 || sources.some((source) => source.kind !== 'object')) return null;
  if (
    sources.every(
      (source) => source.kind === 'object' && !source.members.has(key) && source.closed === true
    )
  )
    return false;
  return null;
}

function capturedOmissionOutcome(node: ts.Node, scope: CollectorScope): boolean | null {
  if (!scope.sourceSummary) return null;
  return omittedParameterConditionOutcome(node, scope.sourceSummary, (name) => {
    const held = lookup(name, scope);
    return held?.kind === 'absent' ? held.bindingNode : undefined;
  });
}

function capturedRuleScalar(node: ts.Node, scope: CollectorScope): ClosedRuleScalar | null {
  if (!scope.sourceSummary) return null;
  return closedRuleScalarValue(
    node,
    scope.sourceSummary,
    (declaration) => {
      if (!ts.isIdentifier(declaration.name)) return null;
      const held = lookup(declaration.name.text, scope);
      if (held.bindingNode !== declaration || held.unknownAlternative) return null;
      if (held.kind === 'absent') return { value: undefined };
      return held.closedRuleScalar ?? null;
    },
    (reference) => {
      const held = lookup(reference.text, scope);
      return held.unknownAlternative
        ? null
        : scope.iterationScalar(reference, held.bindingNode, held.iterationRow, node);
    }
  );
}

function captureStatePresenceSources(
  argument: ts.Node,
  scope: CollectorScope
): HookSourceValue[] | undefined {
  const summary = scope.sourceSummary;
  if (!summary) return undefined;
  const sourceValues = (node: ts.Node): HookSourceValue[] => {
    const value = unwrapTransparent(node);
    if (ts.isIdentifier(value)) {
      const declaration = summary.resolveStableSourceBinding(value);
      if (declaration && ts.isParameter(declaration)) {
        const held = lookup(value.text, scope);
        if (held.bindingNode === declaration)
          return held.whenStateSources?.flatMap((source) => scope.versions.versions(source)) ?? [];
      }
      if (
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer &&
        ts.isIdentifier(unwrapTransparent(declaration.initializer))
      )
        return sourceValues(declaration.initializer);
    }
    const binding = resolveBinding(node, scope);
    return binding.unknownAlternative ? [] : sourceValueCandidates(binding);
  };
  const admitted = canCaptureWhenStateArgument(argument, summary, sourceValues, (parameter) => {
    if (!ts.isIdentifier(parameter.name)) return false;
    const held = lookup(parameter.name.text, scope);
    return held.bindingNode === parameter && (held.whenStateSources?.length ?? 0) > 0;
  });
  return admitted ? sourceValues(argument) : undefined;
}

function capturedStatePresence(
  conditional: ts.ConditionalExpression,
  callback: ts.Node,
  scope: CollectorScope
): boolean | null {
  if (!scope.sourceSummary) return null;
  return closedWhenStatePresence(
    conditional,
    callback,
    scope.sourceSummary,
    (parameter) => {
      if (!ts.isIdentifier(parameter.name)) return null;
      const held = lookup(parameter.name.text, scope);
      if (held.bindingNode !== parameter || held.unknownAlternative) return null;
      return held.whenStateSources ?? null;
    },
    (value) => scope.versions.versions(value)
  );
}

function capturedWhenConditionOutcome(
  conditional: ts.ConditionalExpression,
  callback: ts.Node,
  scope: CollectorScope
): boolean | null {
  if (!scope.sourceSummary) return null;
  const scalar = capturedRuleScalar(conditional.condition, scope);
  const omission = capturedOmissionOutcome(conditional.condition, scope);
  const outcome = omission ?? (scalar ? Boolean(scalar.value) : null);
  if (
    outcome !== null &&
    canPruneClosedWhenCondition(
      conditional,
      callback,
      scope.sourceSummary,
      (node) => (captureStatePresenceSources(node, scope)?.length ?? 0) > 0,
      true,
      omission ?? undefined
    )
  )
    return outcome;
  return capturedStatePresence(conditional, callback, scope);
}

function sourceConditionOutcome(node: ts.Node, scope: CollectorScope): boolean | null {
  const omission = capturedOmissionOutcome(node, scope);
  if (omission !== null) return omission;
  const value = unwrapTransparent(node);
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken) {
    const presence = sourceMemberPresence(value.operand, scope);
    return presence === null ? null : !presence;
  }
  return sourceMemberPresence(value, scope);
}

function resolveExpression(node: ts.Node, scope: CollectorScope): ValueBinding {
  return withTokenGraph(resolveExpressionBase(node, scope), evaluateTokenGraph(node, scope));
}

function resolveExpressionBase(node: ts.Node, scope: CollectorScope): ValueBinding {
  const snapshot = scope.expressionSnapshots?.get(node);
  if (snapshot) return snapshot;
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    return sourceFunctionValue(node, scope);
  }
  if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return asStringValue([node.text]);
  }

  if (ts.isTemplateExpression(node)) {
    const parts = [node.head.text];
    for (const span of node.templateSpans) {
      const value = resolveExpression(span.expression, scope);
      if (value.single == null) return emptyValue();
      parts.push(value.single, span.literal.text);
    }
    return asStringValue([parts.join('')]);
  }

  // The index is the member name a positional pattern binds, and an array may
  // hold tokens and handles at once, so both are read in one pass.
  if (ts.isArrayLiteralExpression(node)) {
    const semantics: SemanticMap = new Map();
    const parts: string[] = [];
    let readsAsTokens = true;
    node.elements.forEach((element, index) => {
      if (ts.isOmittedExpression(element)) {
        readsAsTokens = false;
        return;
      }
      const held = resolveBinding(element, scope);
      if (held.unknownAlternative) {
        readsAsTokens = false;
        return;
      }
      if (held.semantic) semantics.set(String(index), held.semantic);
      if (held.single) parts.push(held.single);
      else readsAsTokens = false;
    });
    // Keep the element list: a comma-joined string cannot tell an element
    // boundary from a comma inside an arbitrary token such as
    // `transition-[color,box-shadow]`.
    const value = readsAsTokens
      ? { ...asStringValue([parts.join(',')]), elements: parts }
      : emptyValue();
    return semantics.size > 0 ? { ...value, semanticMap: semantics } : value;
  }

  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'join'
  ) {
    return resolveJoinCall(node, node.expression, scope);
  }

  if (ts.isIdentifier(node)) {
    return lookup(node.text, scope);
  }

  if (ts.isCallExpression(node)) {
    if (ts.isIdentifier(node.expression) && node.expression.text === 'tw') {
      const strings = node.arguments.flatMap(
        (argument) => resolveExpression(argument, scope).strings
      );
      return asStringValue(strings);
    }
    const source = sourceSummaryValue(node, scope);
    const stateHandles = resolveTrustedKnownAsHookStateHandles(node, scope);
    if (source) {
      if (source.semanticMap?.size) {
        // A source-backed `getState('name')` resolves to one state semantic,
        // while a source-backed result/container resolves to a member map.
        // Keep the former as a leaf so `w.state(facts.getState!('name'))`
        // reaches the same path as a named state-handle member.
        if (source.semanticMap.size === 1 && source.semanticMap.has('__state')) {
          const semantic = source.semanticMap.get('__state');
          const candidates = memberSemantics(semantic);
          return {
            ...asSemanticValue(candidates[0] ?? null),
            alternatives: candidates.slice(1),
            sourceValue: source.resolved.value,
            sourceValues: source.resolvedValues,
          };
        }
        return {
          ...asSemanticMapValue(source.semanticMap),
          sourceValue: source.resolved.value,
          sourceValues: source.resolvedValues,
        };
      }
      // A result may have no immediate state map while still carrying child
      // entries or a projected public handle. Keep that identity for the next
      // member hop instead of turning it into an ordinary empty value. The
      // source summary is authoritative here: known-hook tables are only a
      // fallback when the source path is unavailable altogether.
      return {
        ...emptyValue(),
        sourceValue: source.resolved.value,
        sourceValues: source.resolvedValues,
      };
    }
    if (stateHandles) return asSemanticMapValue(stateHandles);
  }

  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const source = sourceSummaryValue(node, scope);
    if (!source?.semanticMap?.size) {
      const bag = projectedControlStates(node, scope);
      if (bag) return asSemanticMapValue(new Map(bag));
      const leaf = memberName(node);
      const owner = memberOwner(node);
      const semantic = leaf && owner && projectedControlStates(owner, scope)?.get(leaf);
      if (semantic) return asSemanticValue(semantic);
    }
    if (source) {
      if (source.resolved.value.kind === 'object') {
        const candidates = source.resolvedValues ?? [source.resolved.value];
        for (let current: CollectorScope | null = scope; current; current = current.parent) {
          for (const held of current.bindings.values()) {
            if (held.unknownAlternative || held.sourceValue !== source.resolved.value) continue;
            const heldCandidates = sourceValueCandidates(held);
            if (
              heldCandidates.length === candidates.length &&
              candidates.every((candidate) => heldCandidates.includes(candidate))
            )
              return held;
          }
        }
      }
      // A local/container semantic map reflects member writes and branch
      // joins. It is newer than an immutable source snapshot, so use it when
      // available and never reintroduce a stale source candidate. A null
      // source map means one possible source path is unknown, so even an old
      // local semantic must not certify a convenient branch.
      const currentSemantics = readMemberSemantics(node, scope);
      if (currentSemantics.length > 0 && source.semanticMap !== null) {
        return {
          ...asSemanticValue(currentSemantics[0]),
          alternatives: currentSemantics.slice(1),
          sourceValue: source.resolved.value,
          sourceValues: source.resolvedValues,
        };
      }
      if (source.semanticMap?.size) {
        if (source.semanticMap.size === 1 && source.semanticMap.has('__state')) {
          const semantic = source.semanticMap.get('__state');
          const candidates = memberSemantics(semantic);
          return {
            ...asSemanticValue(candidates[0] ?? null),
            alternatives: candidates.slice(1),
            sourceValue: source.resolved.value,
            sourceValues: source.resolvedValues,
          };
        }
        return {
          ...asSemanticMapValue(source.semanticMap),
          sourceValue: source.resolved.value,
          sourceValues: source.resolvedValues,
        };
      }
      return {
        ...emptyValue(),
        sourceValue: source.resolved.value,
        sourceValues: source.resolvedValues,
      };
    }
  }

  // `const controls = { ready: flag }` — a plain container of handles reads the
  // same way an `asHook` bag does, so `w.state(controls.ready)` has a variant.
  if (ts.isPropertyAccessExpression(node) && node.name.text === 'stateHandles') {
    const stateHandles = resolveTrustedKnownAsHookStateHandles(node.expression, scope);
    if (stateHandles) return asSemanticMapValue(stateHandles);
    if (ts.isIdentifier(node.expression)) {
      const hookHandle = lookup(node.expression.text, scope);
      if (hookHandle.semanticMap) return hookHandle;
      // `const inherited = asFormSubmit()` binds a known hook result whose own
      // bag is resolved from the callee, not from an authored producer. Reach
      // the same table here so a variable-bound call lowers exactly like the
      // direct `asFormSubmit().stateHandles` form.
      const declaration = hookHandle.bindingNode;
      if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer) {
        const inherited = resolveTrustedKnownAsHookStateHandles(declaration.initializer, scope);
        if (inherited) return asSemanticMapValue(inherited);
      }
    }
  }

  // `asHook().stateHandles.checked` bound straight to a name. Without this the
  // leaf resolves to nothing and `w.state(checked)` emits no variant, while the
  // same read through a destructure or through the bag resolves fine.
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const semantics = readMemberSemantics(node, scope);
    if (semantics.length > 0) {
      return { ...asSemanticValue(semantics[0]), alternatives: semantics.slice(1) };
    }
  }

  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    // `asHook().stateHandles!` — the bag is optional on the hook result type,
    // so authors reach it through a non-null assertion.
    ts.isNonNullExpression(node)
  ) {
    return resolveExpression(node.expression, scope);
  }

  // A container may hold token data and state handles at once — reading it for
  // one must not discard the other. `const controls = { ready: flag, className:
  // 'bg-red' }` has to answer both `w.state(controls.ready)` and
  // `tw(controls.className)`.
  if (ts.isObjectLiteralExpression(node)) {
    const entries = new Map<string, string[]>();
    const semantics: SemanticMap = new Map();
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = getPropertyName(prop.name);
        if (!key) continue;
        const held = resolveBinding(prop.initializer, scope);
        if (held.unknownAlternative) continue;
        if (held.strings.length > 0) entries.set(key, held.strings);
        if (held.semantic) semantics.set(key, held.semantic);
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const held = lookup(prop.name.text, scope);
        if (held.unknownAlternative) continue;
        if (held.strings.length > 0) entries.set(prop.name.text, held.strings);
        if (held.semantic) semantics.set(prop.name.text, held.semantic);
      }
    }
    const value = asMapValue(entries);
    if (node.properties.some(ts.isSpreadAssignment)) {
      // A spread makes a fresh container and follows authored overwrite
      // order. The shared source graph proves those copied members, while
      // preserving nested identities; a later write to the original outer
      // container must not rewrite this clone's captured State leaves.
      const source = sourceSummaryValue(node, scope);
      const sources = source?.resolvedValues ?? (source ? [source.resolved.value] : []);
      if (source && sources.length > 0 && sources.every(sourceMembersProven))
        return {
          ...value,
          semanticMap: source.semanticMap,
          sourceValue: source.resolved.value,
          sourceValues: sources,
        };
      // An unknown spread can overwrite earlier fields or run getters before
      // later fields are read. Preserve token inventory without certifying a
      // convenient subset of the handle map.
      return value;
    }
    return semantics.size > 0 ? { ...value, semanticMap: semantics } : value;
  }

  if (ts.isElementAccessExpression(node)) {
    const base = resolveExpression(node.expression, scope);
    if (!base.map) return emptyValue();

    if (node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) {
      return asStringValue(base.map.get(node.argumentExpression.text) ?? []);
    }

    const out = new Set<string>();
    for (const strings of base.map.values()) {
      for (const value of strings) out.add(value);
    }
    return asStringValue(Array.from(out));
  }

  if (ts.isConditionalExpression(node)) {
    const branches = [
      resolveExpression(node.whenTrue, scope),
      resolveExpression(node.whenFalse, scope),
    ];
    const values = new Set([...branches[0].strings, ...branches[1].strings]);
    const semanticMap: SemanticMap = new Map();
    for (const branch of branches) {
      for (const [key, semantic] of branch.semanticMap ?? []) {
        const candidates = Array.isArray(semantic) ? semantic : [semantic];
        const previous = semanticMap.get(key);
        const all = [
          ...(previous ? (Array.isArray(previous) ? previous : [previous]) : []),
          ...candidates,
        ];
        const unique = [...new Set(all.filter(Boolean))];
        if (unique.length === 1) semanticMap.set(key, unique[0]);
        else if (unique.length > 1) semanticMap.set(key, unique);
      }
    }
    const sourceValues = [...new Set(branches.flatMap(sourceValueCandidates))];
    const containers = [...new Set(branches.flatMap((branch) => branch.containers ?? [branch]))];
    const result = asStringValue(Array.from(values));
    return {
      ...result,
      ...(semanticMap.size > 0 ? { semanticMap } : {}),
      ...(sourceValues.length > 0 ? { sourceValue: sourceValues[0], sourceValues } : {}),
      ...(containers.length > 0 ? { containers } : {}),
      ...(branches.some((branch) => branch.unknownAlternative) ? { unknownAlternative: true } : {}),
    };
  }

  return emptyValue();
}

function resolveJoinCall(
  node: ts.CallExpression,
  callee: ts.PropertyAccessExpression,
  scope: CollectorScope
): ValueBinding {
  const separatorArg = node.arguments[0];
  const separator =
    separatorArg &&
    (ts.isStringLiteralLike(separatorArg) || ts.isNoSubstitutionTemplateLiteral(separatorArg))
      ? separatorArg.text
      : ',';
  const base = resolveExpression(callee.expression, scope);
  if (base.elements) return asStringValue([base.elements.join(separator)]);
  if (!base.single) return emptyValue();
  return asStringValue([base.single.split(',').join(separator)]);
}

function lookup(name: string, scope: CollectorScope | null): ValueBinding {
  let current = scope;
  while (current) {
    const value = current.bindings.get(name);
    if (value) return value;
    current = current.parent;
  }
  return emptyValue();
}

function resolveBinding(node: ts.Node, scope: CollectorScope): ValueBinding {
  return withTokenGraph(resolveBindingBase(node, scope), evaluateTokenGraph(node, scope));
}

function resolveBindingBase(node: ts.Node, scope: CollectorScope): ValueBinding {
  const snapshot = scope.expressionSnapshots?.get(node);
  if (snapshot) return snapshot;
  const inner = unwrapTransparent(node);
  // The runtime keeps one branch, and whichever it keeps carries its own
  // declared name, so both candidates need a selector and neither may fall
  // back to the expose key.
  if (ts.isConditionalExpression(inner)) {
    const branches = [
      resolveBinding(inner.whenTrue, scope),
      resolveBinding(inner.whenFalse, scope),
    ];
    const hasUnknownBranch = branches.some((branch) => !bindingHasStatePath(branch));
    const branchSourceValues = branches.map(sourceValueCandidates);
    const allSourceBranches = branchSourceValues.every((values) => values.length > 0);
    if (allSourceBranches) {
      const sourceValues = [...new Set(branchSourceValues.flat())];
      const semantics = mergeSourceSemantics(sourceValues);
      const source: ValueBinding = {
        ...branches[0],
        sourceValue: sourceValues[0],
        sourceValues,
        containers: [...new Set(branches.flatMap((branch) => branch.containers ?? [branch]))],
        ...(semantics.size > 0 ? { semanticMap: semantics } : {}),
      };
      if (semantics.size > 0) {
        const entries = [...semantics.values()].flatMap((value) =>
          Array.isArray(value) ? value : [value]
        );
        return {
          ...source,
          semantic: entries[0],
          alternatives: [...new Set(entries.slice(1))],
          ...(hasUnknownBranch ? { unknownAlternative: true } : {}),
        };
      }
      return hasUnknownBranch ? { ...source, unknownAlternative: true } : source;
    }
    const semantics = [...new Set(branches.flatMap(bindingSemantics))];
    if (semantics.length > 0) {
      return {
        ...branches[0],
        semantic: semantics[0],
        alternatives: semantics.slice(1),
        ...(hasUnknownBranch ? { unknownAlternative: true } : {}),
      };
    }
    // Neither branch is a handle, but the name may still be either object, so
    // it carries both and a member write through it reaches both tables.
    // Flattened, because a branch may itself be a conditional: the candidates
    // are the leaves the runtime can land on, not the composites above them.
    // Empty branches still participate: a missing member cannot prove that a
    // logical assignment skips its RHS.
    const containers = branches.flatMap((branch) => branch.containers ?? [branch]);
    if (containers.some((branch) => branch.semanticMap)) return { ...branches[0], containers };
  }

  const semantic = resolveSemanticBinding(node);
  const value = resolveExpression(node, scope);
  const declared = resolveDeclaredStateName(node, scope);
  const withName: ValueBinding = declared ? { ...value, stateName: declared } : value;
  return semantic ? { ...withName, semantic } : withName;
}

/**
 * `def.state.bool('hidden', …)` — the name the prototype declared. `StateKernel`
 * stores it as `__stateSemantic`, and `ExposeStateWebModuleImpl` maps that
 * before it would fall back to the expose key, so this is the name the Web
 * attribute comes from.
 */
/** `x.name` and `x['name']` reach the same member. */
function memberIs(node: ts.Node, name: string): boolean {
  const target = unwrapTransparent(node);
  if (ts.isPropertyAccessExpression(target)) return target.name.text === name;
  if (ts.isElementAccessExpression(target)) {
    const argument = target.argumentExpression;
    return Boolean(argument) && ts.isStringLiteralLike(argument) && argument.text === name;
  }
  return false;
}

function resolveDeclaredStateName(
  initializer: ts.Node,
  scope: CollectorScope
): string | typeof UNKNOWN_STATE_NAME | null {
  const node = unwrapTransparent(initializer);
  if (!ts.isCallExpression(node)) return null;
  const owner = memberOwner(node.expression);
  if (!owner || !memberIs(owner, 'state')) return null;
  const first = node.arguments[0];
  if (!first) return null;
  // The name may be a constant the runtime resolves to a real string. A name
  // this cannot evaluate is still a name at runtime, so it is reported as
  // unknown rather than absent — the expose key must not stand in for it.
  const resolved = ts.isStringLiteralLike(first)
    ? first.text
    : resolveExpression(first, scope).single;
  return resolved ?? UNKNOWN_STATE_NAME;
}

/** A `def.state.*` declaration whose name the extractor cannot evaluate. */
const UNKNOWN_STATE_NAME = Symbol('unknown-state-name');

/**
 * The same normalization `createExposeStateWebNameMap` applies to an
 * unannotated exposed key before it becomes a data attribute.
 */
/**
 * Mirrors `OFFICIAL_EXPOSED_STATE_NAMES` in `@proto.ui/module-expose-state-web`.
 * Duplicated rather than imported so this analyzer stays free of runtime
 * dependencies; `prototype-style-tokens.test.ts` asserts the two are identical.
 */
const OFFICIAL_EXPOSED_STATE_NAMES = Object.freeze({
  '@interaction/disabled': 'disabled',
  '@interaction/hovered': 'hovered',
  '@interaction/pressed': 'pressed',
  '@interaction/focused': 'focused',
  '@focus/focused': 'focused',
  '@interaction/focusVisible': 'focus-visible',
  '@focus/focusVisible': 'focus-visible',
  '@accessibility/expanded': 'expanded',
  '@accessibility/invalid': 'invalid',
  '@accessibility/selected': 'selected',
  '@accessibility/checked': 'checked',
  '@accessibility/current': 'current',
});

/**
 * The variant the Web optimizer emits for an official semantic instead of its
 * attribute. `buildVariant` consults `buildSemanticVariant` first, so an owned
 * `@interaction/hovered` lowers to `hover:`; every other official semantic
 * either has no native variant or is refused by the adapter's native-variant
 * policy and falls back to `data-[…]`, which is what `resolveSemanticBinding`
 * already returns for the matching `fromInteraction` name.
 */
const OFFICIAL_NATIVE_VARIANTS = Object.freeze({
  '@interaction/hovered': 'hover',
  '@interaction/pressed': 'active',
});

const INTERACTION_STATE_SEMANTICS = Object.freeze({
  hovered: 'hover',
  pressed: 'active',
  disabled: 'data-[disabled]',
  focused: 'data-[focused]',
  focusVisible: 'data-[focus-visible]',
});

const ACCESSIBILITY_STATE_SEMANTICS = Object.freeze({
  expanded: 'data-[expanded]',
  invalid: 'data-[invalid]',
  selected: 'data-[selected]',
  checked: 'data-[checked]',
  current: 'data-[current]',
});

/** Both tables inherit `Object.prototype`, so `constructor` is not an entry. */
function officialEntry(table: Readonly<Record<string, string>>, key: string): string | null {
  return Object.hasOwn(table, key) ? table[key] : null;
}

function exposedDataAttributeName(key: string): string {
  // The runtime maps an official semantic before it normalizes anything, so
  // `@accessibility/checked` is `data-checked`, not `data-accessibility-checked`.
  const official = officialEntry(OFFICIAL_EXPOSED_STATE_NAMES, key);
  if (official) return official;
  return key
    .trim()
    .replace(/\s+/g, '-')
    .replace(/\./g, '-')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function collectExposures(root: ts.SourceFile): ExposureMap {
  // Alias edges carry their scope and source position, so two sibling scopes
  // may bind the same name and a later redeclaration cannot rewrite what an
  // earlier expose call captured.
  interface AliasEdge {
    owner: ts.Node;
    name: string;
    target: string;
    at: number;
    conditional: boolean;
    chain: ts.Node[];
    node: ts.Node;
  }
  interface MemberEdge {
    target: string;
    at: number;
    conditional: boolean;
  }
  const aliasEdges: AliasEdge[] = [];
  const declaredIn = new Map<ts.Node, Set<string>>();
  const exposures: Array<{
    handles: Array<{ name: string; at: number }>;
    key: ts.Expression;
    chain: ts.Node[];
  }> = [];

  const unwrapExpression = (node: ts.Node): ts.Node =>
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node)
      ? unwrapExpression(node.expression)
      : node;

  const namesExposeState = (callee: ts.Node): boolean => {
    if (ts.isPropertyAccessExpression(callee)) {
      return callee.name.text === 'state' && namesExposeOwner(callee.expression);
    }
    if (ts.isElementAccessExpression(callee)) {
      const argument = callee.argumentExpression;
      return (
        Boolean(argument) &&
        ts.isStringLiteralLike(argument) &&
        argument.text === 'state' &&
        namesExposeOwner(callee.expression)
      );
    }
    return false;
  };

  const namesExpose = (callee: ts.Node): boolean => {
    if (ts.isPropertyAccessExpression(callee)) return callee.name.text === 'expose';
    if (ts.isElementAccessExpression(callee)) {
      const argument = callee.argumentExpression;
      return Boolean(argument) && ts.isStringLiteralLike(argument) && argument.text === 'expose';
    }
    return false;
  };

  const namesExposeOwner = (node: ts.Node): boolean => {
    const owner = unwrapExpression(node);
    if (ts.isPropertyAccessExpression(owner)) return owner.name.text === 'expose';
    if (ts.isElementAccessExpression(owner)) {
      const argument = owner.argumentExpression;
      return Boolean(argument) && ts.isStringLiteralLike(argument) && argument.text === 'expose';
    }
    return false;
  };

  // `const controls = { ready }; def.expose.state('ready', controls.ready)`
  /**
   * Every handle an initializer may end up naming. A conditional selects one at
   * runtime, so both are recorded: over-approximating gives each candidate its
   * variant, which is safe, while recording neither leaves the chosen one
   * without CSS.
   */
  const aliasTargets = (node: ts.Node): string[] => {
    const value = unwrapExpression(node);
    if (ts.isIdentifier(value)) return [value.text];
    if (ts.isConditionalExpression(value)) {
      return [...aliasTargets(value.whenTrue), ...aliasTargets(value.whenFalse)];
    }
    return [];
  };

  // Scoped like every other binding: a nested `controls` must not answer for
  // an outer one of the same name. Members carry positions for the same reason
  // aliases do: `controls.ready = second` retargets the member from there on.
  const objectMembers = new Map<ts.Node, Map<string, Map<string, MemberEdge[]>>>();

  /** Every member an object literal names, at the position it was written. */
  /**
   * Every object literal an initializer may yield. A conditional selects one at
   * runtime, so both are recorded for the same reason `aliasTargets` fans out.
   */
  const objectLiteralTargets = (node: ts.Node): ts.ObjectLiteralExpression[] => {
    const value = unwrapExpression(node);
    if (ts.isObjectLiteralExpression(value)) return [value];
    if (ts.isConditionalExpression(value)) {
      return [...objectLiteralTargets(value.whenTrue), ...objectLiteralTargets(value.whenFalse)];
    }
    return [];
  };

  const recordObjectLiteral = (
    owner: ts.Node,
    base: string,
    literal: ts.ObjectLiteralExpression,
    at: number,
    conditional: boolean
  ): void => {
    for (const property of literal.properties) {
      if (ts.isShorthandPropertyAssignment(property)) {
        recordMember(owner, base, property.name.text, property.name.text, at, conditional);
      } else if (
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name))
      ) {
        for (const target of aliasTargets(property.initializer)) {
          recordMember(owner, base, property.name.text, target, at, conditional);
        }
      }
    }
  };

  /**
   * `const alias = controls` names one object, so a member written through
   * either name lands on the same table. A base that may be two different
   * objects is left as itself: there is no single table to move.
   */
  const containerRoots = (
    name: string,
    chain: ts.Node[],
    at: number,
    seen = new Set<string>()
  ): string[] => {
    if (seen.has(name)) return [name];
    for (const owner of chain) {
      const candidates = aliasEdges.filter((edge) => edge.owner === owner && edge.name === name);
      if (candidates.length === 0) continue;
      const visible = visibleEdges(candidates, at);
      if (visible.length === 0) return [name];
      const next = new Set([...seen, name]);
      // A base that may be either of two objects writes to both tables, and
      // reads consult both; recording under the alias would reach neither. If
      // every edge out of the name may not have been taken, the name's own
      // table stays a candidate — a literal branch was recorded under it.
      const roots = visible.flatMap((edge) =>
        containerRoots(edge.target, edge.chain ?? chain, edge.at, next)
      );
      return [...new Set(visible.every((edge) => edge.conditional) ? [name, ...roots] : roots)];
    }
    return [name];
  };

  const declaringScopeNode = (chain: ts.Node[], name: string): ts.Node | null =>
    chain.find((candidate) => declaredIn.get(candidate)?.has(name)) ?? null;

  const recordMember = (
    owner: ts.Node,
    base: string,
    key: string,
    target: string,
    at: number,
    conditional: boolean
  ): void => {
    const scoped = objectMembers.get(owner) ?? new Map<string, Map<string, MemberEdge[]>>();
    const members = scoped.get(base) ?? new Map<string, MemberEdge[]>();
    members.set(key, [...(members.get(key) ?? []), { target, at, conditional }]);
    scoped.set(base, members);
    objectMembers.set(owner, scoped);
  };

  /** The identifier member `key` of an initializer names, if it names one. */
  const memberTargetName = (
    initializer: ts.Node,
    key: string,
    chain: ts.Node[],
    at: number
  ): { target: string; at: number } | null => {
    const value = unwrapExpression(initializer);
    if (ts.isObjectLiteralExpression(value)) {
      for (const property of value.properties) {
        if (ts.isShorthandPropertyAssignment(property) && property.name.text === key) {
          return { target: key, at };
        }
        if (
          ts.isPropertyAssignment(property) &&
          (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
          property.name.text === key
        ) {
          const assigned = unwrapExpression(property.initializer);
          return ts.isIdentifier(assigned) ? { target: assigned.text, at } : null;
        }
      }
      return null;
    }
    if (!ts.isIdentifier(value)) return null;
    const [container] = containerRoots(value.text, chain, at);
    for (const scope of chain) {
      const members = objectMembers.get(scope)?.get(container);
      if (!members) continue;
      const edges = members.get(key);
      if (!edges) return null;
      const visible = visibleEdges(edges, at);
      // A pattern binds one name, so several candidates leave it ambiguous.
      return visible.length === 1 ? { target: visible[0].target, at: visible[0].at } : null;
    }
    return null;
  };

  /**
   * The handle each name in a binding pattern ends up on. A pattern aliases the
   * same state object a plain `const publicFlag = flag` does, so it has to
   * create the same edge.
   */
  const patternTargets = (
    name: ts.BindingName,
    initializer: ts.Node,
    chain: ts.Node[],
    at: number
  ): Array<{ name: string; target: string; at: number }> => {
    const out: Array<{ name: string; target: string; at: number }> = [];
    if (ts.isObjectBindingPattern(name)) {
      for (const element of name.elements) {
        if (!ts.isIdentifier(element.name) || element.dotDotDotToken) continue;
        const key = element.propertyName
          ? getPropertyName(element.propertyName)
          : element.name.text;
        if (!key) continue;
        const resolved = memberTargetName(initializer, key, chain, at);
        if (resolved) out.push({ name: element.name.text, ...resolved });
      }
      return out;
    }
    if (!ts.isArrayBindingPattern(name)) return out;
    const values = unwrapExpression(initializer);
    if (!ts.isArrayLiteralExpression(values)) return out;
    name.elements.forEach((element, index) => {
      if (ts.isOmittedExpression(element)) return;
      if (!ts.isIdentifier(element.name) || element.dotDotDotToken) return;
      const value = values.elements[index] && unwrapExpression(values.elements[index]);
      if (value && ts.isIdentifier(value))
        out.push({ name: element.name.text, target: value.text, at });
    });
    return out;
  };

  /**
   * The handles an expose argument may name, each with the position its own
   * edge was written at: a member captured whatever its target named then, not
   * what that name was reassigned to later.
   */
  const resolveHandleNames = (
    node: ts.Node,
    chain: ts.Node[],
    at: number
  ): Array<{ name: string; at: number }> => {
    const value = unwrapExpression(node);
    if (ts.isIdentifier(value)) return [{ name: value.text, at }];
    const owner = memberOwner(value);
    if (!owner) return [];
    const base = unwrapExpression(owner);
    if (!ts.isIdentifier(base)) return [];
    const out: Array<{ name: string; at: number }> = [];
    for (const container of containerRoots(base.text, chain, at)) {
      for (const scope of chain) {
        const members = objectMembers.get(scope)?.get(container);
        if (!members) continue;
        for (const [key, edges] of members) {
          if (!memberIs(value, key)) continue;
          out.push(...visibleEdges(edges, at).map((edge) => ({ name: edge.target, at: edge.at })));
        }
        break;
      }
    }
    return out;
  };

  const addDeclared = (owner: ts.Node, name: string): void => {
    let names = declaredIn.get(owner);
    if (!names) {
      names = new Set();
      declaredIn.set(owner, names);
    }
    names.add(name);
  };

  const visit = (node: ts.Node, chain: ts.Node[]): void => {
    // Every scope the extractor itself creates, so two sibling blocks in one
    // setup may reuse an alias name without either edge overwriting the other.
    const nextChain = createsScope(node) ? [node, ...chain] : chain;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      // `var` binds to the enclosing function however deeply it is nested, so a
      // redeclaration inside a block is the same binding seen from outside it.
      const isVar = isVarList(node.parent);
      const enclosingFn = isVar
        ? ts.findAncestor(node, (candidate) => ts.isFunctionLike(candidate))
        : undefined;
      const enclosingFunctionBody = hasFunctionBody(enclosingFn) ? enclosingFn.body : undefined;
      const owner =
        (enclosingFunctionBody && nextChain.includes(enclosingFunctionBody)
          ? enclosingFunctionBody
          : nextChain[0]) ?? root;
      addDeclared(owner, node.name.text);
      if (node.initializer) {
        const literal = unwrapExpression(node.initializer);
        const conditional = isConditionallyReached(node);
        const literals = objectLiteralTargets(node.initializer);
        for (const held of literals) {
          recordObjectLiteral(
            owner,
            node.name.text,
            held,
            node.getStart(),
            conditional || literals.length > 1
          );
        }
        void literal;
        for (const target of aliasTargets(node.initializer)) {
          aliasEdges.push({
            owner,
            name: node.name.text,
            target,
            at: node.getStart(),
            conditional,
            chain: [...nextChain, root],
            node,
          });
        }
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      !ts.isIdentifier(node.name) &&
      node.initializer &&
      nextChain.length > 0
    ) {
      const owner = nextChain[0] ?? root;
      const at = node.getStart();
      const conditional = isConditionallyReached(node);
      for (const alias of patternTargets(node.name, node.initializer, nextChain, at)) {
        addDeclared(owner, alias.name);
        // The edge sits where the member was written, so following it resolves
        // the target as it stood then.
        aliasEdges.push({
          owner,
          name: alias.name,
          target: alias.target,
          at: alias.at,
          conditional,
          chain: [...nextChain, root],
          node,
        });
      }
    }
    // Writing through the container moves the handle the same way, so the
    // member the exposure reads is the one assigned last before it.
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      // A cast or a pair of parentheses names the same member, so the write
      // reaches the same container.
      (ts.isPropertyAccessExpression(unwrapTransparent(node.left)) ||
        ts.isElementAccessExpression(unwrapTransparent(node.left)))
    ) {
      const base = unwrapExpression(memberOwner(node.left) ?? node.left);
      const member = memberName(node.left);
      if (ts.isIdentifier(base)) {
        const chain = [...nextChain, root];
        const at = node.getStart();
        const containers = containerRoots(base.text, chain, at);
        // A write the source may skip, one that has not run, one that may land
        // on either of two objects, or one whose key is not statically known:
        // in each case the member may still hold what it held before.
        const conditional =
          isConditionallyReached(node) ||
          isDeferredWrite(node, enclosingFunction(declaringScopeNode(chain, containers[0]))) ||
          containers.length > 1 ||
          member === null;
        for (const container of containers) {
          const owner =
            chain.find((candidate) => declaredIn.get(candidate)?.has(container)) ??
            nextChain[0] ??
            root;
          // An unreadable key may be any member the container already has.
          const keys =
            member === null
              ? [...(objectMembers.get(owner)?.get(container)?.keys() ?? [])]
              : [member];
          for (const key of keys) {
            for (const target of aliasTargets(node.right)) {
              recordMember(owner, container, key, target, at, conditional);
            }
          }
        }
      }
    }
    // A plain reassignment moves the handle just as a declaration does.
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    ) {
      // An assignment does not declare, so it belongs to whichever scope owns
      // the binding — otherwise a reassignment inside a nested block would be
      // invisible to an exposure written outside it.
      const leftText = node.left.text;
      const owner =
        [...nextChain, root].find((candidate) => declaredIn.get(candidate)?.has(leftText)) ??
        nextChain[0] ??
        root;
      const conditional = isConditionallyReached(node);
      const replacements = objectLiteralTargets(node.right);
      // A conditional may mix a literal with a name; when it can yield more
      // than one value neither outcome is certain.
      // Every branch counts, not only the ones this recognizes: an
      // unrecognized branch is still a value the name may end up holding.
      const valueCount = conditionalLeafCount(node.right);
      for (const replacement of replacements) {
        recordObjectLiteral(
          owner,
          leftText,
          replacement,
          node.getStart(),
          // Either literal may be the one the runtime took, and the name may
          // still hold the container it replaced.
          conditional || valueCount > 1
        );
      }
      for (const target of aliasTargets(node.right)) {
        aliasEdges.push({
          owner,
          name: leftText,
          target,
          at: node.getStart(),
          conditional: conditional || valueCount > 1,
          chain: [...nextChain, root],
          node,
        });
      }
    }
    if (
      ts.isCallExpression(node) &&
      (namesExposeState(unwrapExpression(node.expression)) ||
        // `def.expose('ready', state)` — the generic entry wraps a state handle,
        // so the Web optimizer lowers rules on it just the same.
        namesExpose(unwrapExpression(node.expression)))
    ) {
      const [nameArg, handleArg] = node.arguments;
      const handles = handleArg
        ? resolveHandleNames(handleArg, [...nextChain, root], node.getStart())
        : [];
      if (nameArg && handles.length > 0) {
        exposures.push({ handles, key: nameArg, chain: [...nextChain, root] });
      }
    }
    ts.forEachChild(node, (child) => visit(child, nextChain));
  };
  visit(root, []);

  // The edge in effect where the exposure was written, nearest scope first.
  // Every edge written at the latest position at or before `at`, nearest scope
  // first. A conditional contributes several edges at one position.
  const lookupAliases = (name: string, chain: ts.Node[], at: number): AliasEdge[] => {
    // A write in another function is unordered against this read, so it adds a
    // candidate rather than replacing one.
    const readFunction = enclosingFunction(chain[0] ?? null);
    const ordered = (edge: AliasEdge): AliasEdge =>
      edge.conditional || !edge.node || !isDeferredWrite(edge.node, readFunction)
        ? edge
        : { ...edge, conditional: true };
    for (const owner of chain) {
      const candidates = aliasEdges
        .filter((edge) => edge.owner === owner && edge.name === name)
        .map(ordered);
      if (candidates.length === 0) continue;
      return visibleEdges(candidates, at);
    }
    return [];
  };

  // Each hop resolves where that edge was created, not where the exposure was
  // written: an alias captured its target at its own initialization, so a later
  // redeclaration of the intermediate name cannot retarget it.
  // A conditional alias records one edge per branch, so resolution fans out
  // rather than picking one: whichever handle the runtime selects has a variant.
  const rootNames = (
    name: string,
    chain: ts.Node[],
    at: number,
    seen = new Set<string>()
  ): Array<{ name: string; chain: ts.Node[] }> => {
    if (seen.has(name)) return [{ name, chain }];
    const edges = lookupAliases(name, chain, at);
    if (edges.length === 0) return [{ name, chain }];
    const next = new Set([...seen, name]);
    // An alias captured its target where the alias was written, so a name the
    // exposure site shadows must not answer for it.
    return edges.flatMap((edge) => rootNames(edge.target, edge.chain ?? chain, edge.at, next));
  };

  // An exposure names a binding, and a binding lives in one scope. Recording it
  // by name alone would let a sibling prototype that reuses the same local name
  // inherit an exposure its own runtime never registers.
  const declaringScope = (name: string, chain: ts.Node[]): ts.Node | undefined =>
    chain.find((candidate) => declaredIn.get(candidate)?.has(name)) ?? chain[chain.length - 1];

  const byScope: ExposureMap = new Map();
  for (const { handles, key, chain } of exposures) {
    // Both the alias and the handle it names carry the same state id.
    const named = handles.flatMap((handle) => [
      { name: handle.name, chain },
      ...rootNames(handle.name, chain, handle.at),
    ]);
    const seen = new Set<string>();
    for (const entry of named) {
      const owner = declaringScope(entry.name, entry.chain);
      if (!owner) continue;
      const identity = `${entry.name}\u0000${owner.pos}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const scoped = byScope.get(owner) ?? new Map<string, ts.Expression>();
      if (!scoped.has(entry.name)) scoped.set(entry.name, key);
      byScope.set(owner, scoped);
    }
  }
  return byScope;
}

/**
 * The Web attribute comes from `__stateSemantic` — the declared name — and only
 * falls back to the expose key, so a state exposed under a different key still
 * lowers to its declared name. A handle that already carries an official
 * semantic keeps it, which is the same precedence the runtime applies.
 */
function applyExposure(
  name: string,
  binding: ValueBinding,
  scope: CollectorScope,
  exposures: ExposureMap | undefined
): ValueBinding {
  if (!exposures || binding.semantic) return binding;
  let key: ts.Expression | undefined;
  for (
    let current: CollectorScope | null = scope;
    current && key === undefined;
    current = current.parent
  ) {
    if (current.node) key = exposures.get(current.node)?.get(name);
  }
  if (!key) return binding;
  // `__stateSemantic` wins at runtime, so a declared name this cannot read
  // leaves no safe selector to emit; the expose key would be the wrong one.
  if (binding.stateName === UNKNOWN_STATE_NAME) return binding;
  const exposedKey = ts.isStringLiteralLike(key) ? key.text : resolveExpression(key, scope).single;
  const declared = binding.stateName ?? exposedKey ?? '';
  // An owned state may carry an official semantic itself, and the optimizer
  // lowers that to a native variant before it ever reaches the attribute.
  const native = officialEntry(OFFICIAL_NATIVE_VARIANTS, declared);
  if (native) return { ...binding, semantic: native };
  const attribute = exposedDataAttributeName(declared);
  if (!attribute) return binding;
  return { ...binding, semantic: `data-[${attribute}]` };
}

function resolveSemanticBinding(node: ts.Node): string | null {
  if (
    !ts.isCallExpression(node) ||
    !isPropertyAccessChain(node.expression, ['state', 'fromInteraction'])
  ) {
    if (
      !ts.isCallExpression(node) ||
      !isPropertyAccessChain(node.expression, ['state', 'fromAccessibility'])
    ) {
      return null;
    }
  }

  if (!ts.isPropertyAccessExpression(node.expression)) return null;
  const kind = node.expression.name.text === 'fromInteraction' ? 'interaction' : 'accessibility';
  const firstArg = node.arguments[0];
  if (!firstArg || !ts.isStringLiteralLike(firstArg)) return null;
  const name = firstArg.text;
  return officialEntry(
    kind === 'interaction' ? INTERACTION_STATE_SEMANTICS : ACCESSIBILITY_STATE_SEMANTICS,
    name
  );
}

function resolveKnownAsHookStateHandles(node: ts.Node): Map<string, string> | null {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return null;

  const hookName = node.expression.text;
  const COMMAND_STATE_VARIANTS: readonly [string, string][] = [
    ['disabled', 'data-[disabled]'],
    ['hovered', 'data-[hovered]'],
    ['focused', 'data-[focused]'],
    ['focusVisible', 'data-[focus-visible]'],
    ['pressed', 'data-[pressed]'],
  ];

  if (
    hookName === 'asFormSubmit' ||
    hookName === 'asFormReset' ||
    hookName === 'asDialogTrigger' ||
    hookName === 'asDialogClose' ||
    hookName === 'asDropdownTrigger' ||
    hookName === 'asHoverCardTrigger' ||
    hookName === 'asTooltipTrigger'
  ) {
    return new Map(COMMAND_STATE_VARIANTS);
  }

  if (hookName === 'asCollapsibleTrigger' || hookName === 'asAccordionTrigger') {
    const entries: [string, string][] = [
      ...COMMAND_STATE_VARIANTS,
      ['expanded', 'data-[expanded]'],
    ];
    if (hookName === 'asAccordionTrigger') {
      entries.push(['collapseBlocked', 'data-[collapse-blocked]']);
    }
    return new Map(entries);
  }

  if (hookName === 'asFieldLabel') {
    return new Map([
      ['disabled', 'data-[disabled]'],
      ['required', 'data-[required]'],
    ]);
  }

  if (hookName === 'asFieldTextControl') {
    return new Map([
      ['value', 'data-[value]'],
      ['disabled', 'data-[disabled]'],
      ['readOnly', 'data-[read-only]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['composing', 'data-[composing]'],
    ]);
  }

  if (hookName === 'asSelectTrigger') {
    // Select Trigger is the one command surface that also reports whether it is
    // still showing its placeholder.
    return new Map([...COMMAND_STATE_VARIANTS, ['placeholder', 'data-[placeholder]']]);
  }

  if (hookName === 'asDropdownItem') {
    return new Map([...COMMAND_STATE_VARIANTS, ['active', 'data-[active]']]);
  }

  if (hookName === 'asSelectItem') {
    return new Map([
      ...COMMAND_STATE_VARIANTS,
      ['active', 'data-[active]'],
      ['selected', 'data-[selected]'],
    ]);
  }

  if (hookName === 'asButton') {
    return new Map([
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['pressed', 'data-[pressed]'],
      ['focusVisible', 'data-[focus-visible]'],
    ]);
  }

  if (hookName === 'asCheckboxRoot') {
    return new Map([
      ['checked', 'data-[checked]'],
      ['indeterminate', 'data-[indeterminate]'],
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['pressed', 'data-[pressed]'],
    ]);
  }

  if (hookName === 'asCheckboxIndicator') {
    return new Map([
      ['checked', 'data-[checked]'],
      ['indeterminate', 'data-[indeterminate]'],
    ]);
  }

  if (hookName === 'asRadioGroupItem') {
    return new Map([...COMMAND_STATE_VARIANTS, ['checked', 'data-[checked]']]);
  }

  if (hookName === 'asRadioGroupIndicator') {
    return new Map([
      ['checked', 'data-[checked]'],
      ['disabled', 'data-[disabled]'],
    ]);
  }

  if (hookName === 'asScrollAreaViewport') {
    return new Map([
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
    ]);
  }

  if (hookName === 'asSwitchRoot') {
    return new Map([
      ['checked', 'data-[checked]'],
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['pressed', 'data-[pressed]'],
    ]);
  }

  if (hookName === 'asSwitchThumb') {
    return new Map([
      ['checked', 'data-[checked]'],
      ['disabled', 'data-[disabled]'],
    ]);
  }

  if (hookName === 'asToggle') {
    return new Map([
      ['active', 'data-[active]'],
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['pressed', 'data-[pressed]'],
    ]);
  }

  if (hookName === 'asTabsTrigger') {
    return new Map([
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['pressed', 'data-[pressed]'],
      ['selected', 'data-[selected]'],
    ]);
  }

  if (hookName === 'asTabsContent') {
    return new Map([
      ['current', 'data-[current]'],
      ['hidden', 'data-[hidden]'],
    ]);
  }

  if (
    hookName === 'asDialogMask' ||
    hookName === 'asDialogContent' ||
    hookName === 'asHoverCardContent'
  ) {
    return new Map([['open', 'data-[open]']]);
  }

  if (hookName === 'asDialogTrigger' || hookName === 'asDialogClose') {
    return new Map([
      ['disabled', 'data-[disabled]'],
      ['hovered', 'data-[hovered]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['pressed', 'data-[pressed]'],
    ]);
  }

  if (hookName === 'asTextareaRoot') {
    return new Map([
      ['value', 'data-[value]'],
      ['disabled', 'data-[disabled]'],
      ['readOnly', 'data-[read-only]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['composing', 'data-[composing]'],
    ]);
  }

  if (hookName === 'asInputRoot') {
    return new Map([
      ['value', 'data-[value]'],
      ['disabled', 'data-[disabled]'],
      ['readOnly', 'data-[read-only]'],
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
      ['composing', 'data-[composing]'],
    ]);
  }

  if (hookName === 'asAsyncRegionRoot') {
    return new Map([['busy', 'data-[busy]']]);
  }

  if (hookName === 'asScrollAreaViewport') {
    return new Map([
      ['focused', 'data-[focused]'],
      ['focusVisible', 'data-[focus-visible]'],
    ]);
  }

  if (hookName === 'asSeparatorRoot' || hookName === 'asScrollAreaScrollbar') {
    return new Map([['orientation', 'data-[orientation]']]);
  }

  return null;
}

function skipWrappers(node: ts.Node): ts.Node {
  return ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node)
    ? skipWrappers(node.expression)
    : node;
}

/** The call that an expression is, or that gave the name it consists of. */
function calledBy(node: ts.Node, scope: CollectorScope): ts.CallExpression | null {
  let call = skipWrappers(node);
  if (ts.isIdentifier(call)) {
    const declaration = lookup(call.text, scope).bindingNode;
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer)
      return null;
    call = skipWrappers(declaration.initializer);
  }
  return ts.isCallExpression(call) ? call : null;
}

function lendsFieldStates(node: ts.Node, scope: CollectorScope): boolean {
  const call = calledBy(node, scope);
  const callee = call && skipWrappers(call.expression);
  const name = call?.arguments[0];
  return (
    !!callee &&
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'getAsHookHandle' &&
    !!name &&
    ts.isStringLiteralLike(name) &&
    /^as-(optional-)?field-control$/.test(name.text)
  );
}

const PROJECTED_CONTROL_STATES: ReadonlyMap<string, string> = new Map(
  [
    'disabled',
    'readOnly',
    'hovered',
    'focused',
    'focusVisible',
    'pressed',
    'composing',
    'checked',
    'indeterminate',
  ].map((name) => [name, `data-[${exposedDataAttributeName(name)}]`])
);
const FIELD_BINDING_STATES: ReadonlyMap<string, string> = new Map(
  ['invalid', 'pending', 'fieldDisabled', 'fieldReadOnly', 'fieldRequired'].map((name) => [
    name,
    `data-[${exposedDataAttributeName(name)}]`,
  ])
);

/**
 * The states of an official Base control: `control.stateHandles`, and `binding.state` of the
 * handle under which it lends the facts of its Field. A 0.4 control builds both in a projection
 * that the source summary may not be able to follow. The Web names these states after their keys
 * on every control, so the keys alone say which selectors the control will write.
 */
function projectedControlStates(
  node: ts.Node,
  scope: CollectorScope
): ReadonlyMap<string, string> | null {
  const bag = skipWrappers(node);
  const member = ts.isPropertyAccessExpression(bag) ? bag.name.text : null;
  const owner = ts.isPropertyAccessExpression(bag) ? bag.expression : bag;
  if (member === 'state') return lendsFieldStates(owner, scope) ? FIELD_BINDING_STATES : null;
  const call = calledBy(owner, scope);
  const callee = call && skipWrappers(call.expression);
  if (!callee || !ts.isIdentifier(callee)) return null;
  const control = OFFICIAL_CONTROL.exec(importOf(callee) ?? '');
  // This one lends the fact without a handle around it: `trigger.invalid`.
  if (control && member === null && callee.text === 'asFieldSelectTrigger')
    return FIELD_BINDING_STATES;
  // The 0.4 entry gives the states themselves, the 0.3 one puts them under `stateHandles`.
  return control && (control[2] ? member === null : member === 'stateHandles')
    ? PROJECTED_CONTROL_STATES
    : null;
}

const OFFICIAL_CONTROL =
  /^@proto\.ui\/prototypes-base\/(field|input|input-otp|number-field|textarea)(\/.+\/proto)?$/;

/** The module that a name of this file is imported from. */
function importOf(name: ts.Identifier): string | null {
  for (const statement of name.getSourceFile().statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier))
      continue;
    const names = statement.importClause?.namedBindings;
    if (
      names &&
      ts.isNamedImports(names) &&
      names.elements.some((element) => element.name.text === name.text)
    )
      return statement.moduleSpecifier.text;
  }
  return null;
}

function resolveTrustedKnownAsHookStateHandles(
  node: ts.Node,
  scope: CollectorScope
): Map<string, string> | null {
  const table = resolveKnownAsHookStateHandles(node);
  if (!table || !ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return table;
  // An authored producer owns its public handle even when its projection is
  // unsupported. Missing source proof cannot be replaced by a spelling table.
  if (scope.sourceSummary?.isAuthoredProducerCall(node, node.getSourceFile())) return null;
  const binding = lookup(node.expression.text, scope);
  // A default import names the module's default export, not a built-in hook.
  // Only a proven authored producer may stand behind such a name, and the
  // source summary resolves that one; the spelling proves nothing.
  if (binding?.defaultImport) return null;
  // A known spelling is only a fallback for an unavailable imported binding.
  // A local value with that spelling may be a lookalike or an unknown branch;
  // source summaries and lexical scope must remain authoritative for it.
  if (binding?.kind && !binding.importedBinding && binding.kind !== 'tokenImport') return null;
  return table;
}

/**
 * Asks the same resolver the extractor uses, so a coverage gate cannot drift by
 * keeping its own copy of the hook list. Returns null when the hook has no
 * entry, which is exactly the case where a rule keyed on its state handles
 * silently produces no variant token.
 */
export function loweredHookStates(hookName: string): Map<string, string> | null {
  const probe = ts.factory.createCallExpression(
    ts.factory.createIdentifier(hookName),
    undefined,
    []
  );
  const resolved = resolveKnownAsHookStateHandles(probe);
  return resolved ? new Map(resolved) : null;
}

function collectRuleVariantTokens(
  node: ts.CallExpression,
  scope: CollectorScope,
  tokens: Set<string>,
  exposures: ExposureMap,
  rootTokens?: Set<string>
): void {
  const config = node.arguments[0];
  if (!config || !ts.isObjectLiteralExpression(config)) return;

  const whenProp = config.properties.find(
    (prop) => ts.isPropertyAssignment(prop) && getPropertyName(prop.name) === 'when'
  );
  const intentProp = config.properties.find(
    (prop) => ts.isPropertyAssignment(prop) && getPropertyName(prop.name) === 'intent'
  );
  const styleProp = config.properties.find(
    (prop) => ts.isPropertyAssignment(prop) && getPropertyName(prop.name) === 'style'
  );
  if (!whenProp || !ts.isPropertyAssignment(whenProp)) return;

  const intent = intentProp && ts.isPropertyAssignment(intentProp) ? intentProp.initializer : null;
  const style = styleProp && ts.isPropertyAssignment(styleProp) ? styleProp.initializer : null;
  if (!intent && !style) return;
  const chains = intent
    ? analyzeWhenVariants(whenProp.initializer, scope)
    : analyzeAuthoringWhenVariants(whenProp.initializer, scope);
  if (chains.length === 0) return;

  const values = intent
    ? collectTwTokens(intent, scope, exposures)
    : resolveExpression(style!, scope).strings.flatMap(splitTokens);
  for (const chain of chains) {
    const prefix = chain.join(':');
    for (const token of values) {
      const variant = `${prefix}:${token}`;
      tokens.add(variant);
      rootTokens?.add(variant);
    }
  }
}

function analyzeAuthoringWhenVariants(node: ts.Node, scope: CollectorScope): string[][] {
  const callback = unwrapTransparent(node);
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return [];
  const parameter = callback.parameters[0];
  if (
    !parameter ||
    !ts.isIdentifier(parameter.name) ||
    parameter.initializer ||
    parameter.dotDotDotToken
  ) {
    return [];
  }
  const receiver = parameter.name.text;
  let body: ts.Node = callback.body;
  if (ts.isBlock(body)) {
    if (body.statements.length !== 1 || !ts.isReturnStatement(body.statements[0])) return [];
    if (!body.statements[0].expression) return [];
    body = body.statements[0].expression;
  }

  const readGetTarget = (expr: ts.Node): ts.Expression | null => {
    const unwrapped = unwrapTransparent(expr);
    if (
      !ts.isCallExpression(unwrapped) ||
      unwrapped.arguments.length !== 1 ||
      !ts.isPropertyAccessExpression(unwrapped.expression) ||
      unwrapped.expression.name.text !== 'get'
    ) {
      return null;
    }
    const owner = unwrapTransparent(unwrapped.expression.expression);
    if (!ts.isIdentifier(owner) || owner.text !== receiver) return null;
    return unwrapped.arguments[0]!;
  };

  const groups: string[][] = [];
  let incomplete = false;

  const visitLeaf = (expr: ts.Node, negated: boolean): void => {
    if (incomplete) return;
    const current = unwrapTransparent(expr);
    if (
      ts.isPrefixUnaryExpression(current) &&
      current.operator === ts.SyntaxKind.ExclamationToken
    ) {
      visitLeaf(current.operand, !negated);
      return;
    }
    if (ts.isBinaryExpression(current)) {
      if (current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && !negated) {
        visitLeaf(current.left, false);
        visitLeaf(current.right, false);
        return;
      }
      if (
        (current.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          current.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
        !negated
      ) {
        const isNotEq = current.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
        const leftTarget = readGetTarget(current.left);
        const rightTarget = readGetTarget(current.right);
        const target = leftTarget ?? rightTarget;
        const literal = leftTarget
          ? unwrapTransparent(current.right)
          : unwrapTransparent(current.left);
        if (!target || !ts.isExpression(literal)) {
          incomplete = true;
          return;
        }
        const semantics = resolveStateHandleSemantics(target, scope);
        if (semantics.length === 0) {
          incomplete = true;
          return;
        }
        const effectiveExpected: ts.Expression | undefined = isNotEq
          ? literal.kind === ts.SyntaxKind.TrueKeyword
            ? ts.factory.createFalse()
            : literal.kind === ts.SyntaxKind.FalseKeyword
              ? ts.factory.createTrue()
              : undefined
          : literal;
        if (!effectiveExpected) {
          incomplete = true;
          return;
        }
        const variants = semantics
          .map((semantic) => resolveStateEqVariant(semantic, effectiveExpected, scope))
          .filter((variant): variant is string => Boolean(variant));
        if (variants.length === 0) {
          incomplete = true;
          return;
        }
        groups.push([...new Set(variants)]);
        return;
      }
      incomplete = true;
      return;
    }
    const target = readGetTarget(current);
    if (!target) {
      incomplete = true;
      return;
    }
    const semantics = resolveStateHandleSemantics(target, scope);
    if (semantics.length === 0) {
      incomplete = true;
      return;
    }
    const expected = negated ? ts.factory.createFalse() : ts.factory.createTrue();
    const variants = semantics
      .map((semantic) => resolveStateEqVariant(semantic, expected, scope))
      .filter((variant): variant is string => Boolean(variant));
    if (variants.length === 0) {
      incomplete = true;
      return;
    }
    groups.push([...new Set(variants)]);
  };

  visitLeaf(body, false);
  if (incomplete || groups.length === 0) return [];
  let chains: string[][] = [[]];
  for (const group of groups) {
    chains = chains.flatMap((chain) => group.map((variant) => [...chain, variant]));
  }
  return chains
    .map((chain) => canonicalizeLoweredVariants(chain))
    .filter((chain) => chain.length > 0 && !chain.every(isNegativeDataVariant));
}

/**
 * Every selector chain the rule may lower to. A condition whose handle is not
 * statically single-valued contributes one alternative per candidate, and the
 * runtime takes exactly one of them, so each combination needs its own tokens.
 */
/** Only prove ineligibility of a direct, actually returned WhenBuilder expression.
 * Unknown aliases/helper returns retain the existing collector boundary; this is
 * not a second evaluator or a claim that all return/control-flow shapes resolve. */
function hasProvenRuntimeOnlyReturnedCondition(
  node: ts.Node,
  scope: CollectorScope,
  selectedConditions: ReadonlyMap<ts.ConditionalExpression, boolean> = new Map()
): boolean {
  const callback = unwrapTransparent(node);
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return false;
  const parameter = callback.parameters[0];
  if (
    !parameter ||
    !ts.isIdentifier(parameter.name) ||
    parameter.initializer ||
    parameter.dotDotDotToken
  )
    return false;
  const receiver = parameter.name.text;
  let returned: ts.Node = callback.body;
  if (ts.isBlock(returned)) {
    const statements = returned.statements;
    const last = statements.at(-1);
    if (!last || !ts.isReturnStatement(last) || !last.expression) return false;
    if (
      statements
        .slice(0, -1)
        .some(
          (statement) =>
            !ts.isExpressionStatement(statement) &&
            !ts.isVariableStatement(statement) &&
            !ts.isFunctionDeclaration(statement) &&
            !ts.isEmptyStatement(statement)
        )
    )
      return false;
    returned = last.expression;
  }
  // Reassignment or replacement of a builder member invalidates this direct
  // receiver proof. Do not use a method's spelling to infer another object's IR.
  let receiverWritten = false;
  let receiverEscaped = false;
  const isReceiverRoot = (value: ts.Node): boolean => {
    let root = unwrapTransparent(value);
    while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root))
      root = unwrapTransparent(root.expression);
    return ts.isIdentifier(root) && root.text === receiver;
  };
  const inspectWrites = (current: ts.Node): void => {
    if (
      ts.isIdentifier(current) &&
      current.text === receiver &&
      !(
        (ts.isPropertyAccessExpression(current.parent) ||
          ts.isElementAccessExpression(current.parent)) &&
        current.parent.expression === current
      )
    )
      receiverEscaped = true;
    if (ts.isDeleteExpression(current) && isReceiverRoot(current.expression))
      receiverWritten = true;
    if (
      ts.isBinaryExpression(current) &&
      current.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      current.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      isReceiverRoot(current.left)
    )
      receiverWritten = true;
    if (
      (ts.isPrefixUnaryExpression(current) || ts.isPostfixUnaryExpression(current)) &&
      (current.operator === ts.SyntaxKind.PlusPlusToken ||
        current.operator === ts.SyntaxKind.MinusMinusToken) &&
      isReceiverRoot(current.operand)
    )
      receiverWritten = true;
    ts.forEachChild(current, inspectWrites);
  };
  inspectWrites(callback.body);
  if (receiverWritten || receiverEscaped) return false;
  const callOnBuilder = (
    value: ts.Node
  ): (ts.CallExpression & { readonly expression: ts.PropertyAccessExpression }) | null => {
    const expression = unwrapTransparent(value);
    if (!ts.isCallExpression(expression) || !ts.isPropertyAccessExpression(expression.expression))
      return null;
    const owner = unwrapTransparent(expression.expression.expression);
    return ts.isIdentifier(owner) && owner.text === receiver
      ? (expression as ts.CallExpression & { readonly expression: ts.PropertyAccessExpression })
      : null;
  };
  const runtimeOnly = (value: ts.Node): boolean => {
    const expression = unwrapTransparent(value);
    if (ts.isConditionalExpression(expression)) {
      const outcome =
        selectedConditions.get(expression) ?? capturedWhenConditionOutcome(expression, node, scope);
      return outcome === null
        ? false
        : runtimeOnly(outcome ? expression.whenTrue : expression.whenFalse);
    }
    if (ts.isSpreadElement(expression)) return runtimeOnly(expression.expression);
    if (ts.isArrayLiteralExpression(expression)) return expression.elements.some(runtimeOnly);
    const call = callOnBuilder(expression);
    if (call) {
      const method = call.expression.name.text;
      if (method === 'any' || method === 'not') return true;
      if (method === 'all') return call.arguments.some(runtimeOnly);
    }
    if (
      ts.isCallExpression(expression) &&
      ts.isPropertyAccessExpression(expression.expression) &&
      expression.expression.name.text === 'eq'
    ) {
      const subject = callOnBuilder(expression.expression.expression);
      const key = subject?.arguments[0];
      const expected = expression.arguments[0];
      // Prop dependencies keep the complete Rule on the runtime plan. The
      // State leaves in the same selected branch must not become a partial CSS
      // selector which drops that prop guard (rule-expose-state-web/create.ts).
      if (subject?.expression.name.text === 'prop') return true;
      if (
        subject?.expression.name.text === 'meta' &&
        key &&
        expected &&
        ts.isStringLiteralLike(key) &&
        ts.isStringLiteralLike(expected)
      )
        return key.text !== 'colorScheme' || expected.text !== 'dark';
    }
    return false;
  };
  return runtimeOnly(returned);
}

function analyzeWhenVariants(
  node: ts.Node,
  scope: CollectorScope,
  selectedConditions: ReadonlyMap<ts.ConditionalExpression, boolean> = new Map()
): string[][] {
  if (hasProvenRuntimeOnlyReturnedCondition(node, scope, selectedConditions)) return [];
  const groups: string[][] = [];
  const state: {
    unresolvedConditional: ts.ConditionalExpression | null;
    incompleteAlternative: boolean;
  } = {
    unresolvedConditional: null,
    incompleteAlternative: false,
  };

  visit(node);
  // An alternative is a complete returned When expression. A private State or
  // unsupported meta leaf cannot disappear while its public siblings become
  // a partial selector. This constraint belongs to the inventory expansion;
  // it does not widen the ordinary Rule's proof boundary.
  if (state.incompleteAlternative) return [];
  if (state.unresolvedConditional) {
    const conditional = state.unresolvedConditional;
    const condition = unwrapTransparent(conditional.condition);
    const sources = captureStatePresenceSources(condition, scope);
    const knownCapture =
      lendsFieldStates(condition, scope) ||
      ((sources?.length ?? 0) > 0 &&
        (sources?.every((value) => value.kind === 'object' || value.kind === 'state') ?? false));
    // This inventory does not select a branch or certify State presence. Only
    // an existing captured object/State and the closed When DSL can contribute
    // the union of whole returned alternatives. Opaque predicates, receivers
    // and member reads retain the existing boundary. Keep enumeration bounded.
    if (
      selectedConditions.size >= 4 ||
      !ts.isIdentifier(condition) ||
      (!knownCapture && resolveStateHandleSemantics(condition, scope).length === 0) ||
      !scope.sourceSummary ||
      !canPruneClosedWhenCondition(
        conditional,
        node,
        scope.sourceSummary,
        (value) => resolveStateHandleSemantics(value, scope).length > 0,
        true
      )
    )
      return [];
    // Each traversal retains its own prop/any/not/meta eligibility checks.
    // Concatenating leaves from both branches would invent a selector which
    // the Runtime never returns; the ordinary Rule proof remains unchanged.
    return [true, false].flatMap((outcome) =>
      analyzeWhenVariants(node, scope, new Map([...selectedConditions, [conditional, outcome]]))
    );
  }
  let chains: string[][] = [[]];
  for (const group of groups) {
    chains = chains.flatMap((chain) => group.map((variant) => [...chain, variant]));
  }
  return chains
    .map((chain) => canonicalizeLoweredVariants(chain))
    .filter((chain) => chain.length > 0 && !chain.every(isNegativeDataVariant));

  function visit(current: ts.Node): void {
    if (ts.isConditionalExpression(current)) {
      const outcome =
        selectedConditions.get(current) ?? capturedWhenConditionOutcome(current, node, scope);
      if (outcome !== null) {
        visit(outcome ? current.whenTrue : current.whenFalse);
        return;
      }
      state.unresolvedConditional ??= current;
      return;
    }
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      visit(current.body);
      return;
    }

    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isTypeAssertionExpression(current)
    ) {
      visit(current.expression);
      return;
    }

    if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
      const method = current.expression.name.text;

      if (method === 'all' || method === 'any') {
        for (const arg of current.arguments) visit(arg);
        return;
      }

      if (method === 'eq') {
        const subject = current.expression.expression;
        if (ts.isCallExpression(subject) && ts.isPropertyAccessExpression(subject.expression)) {
          const subjectMethod = subject.expression.name.text;
          if (subjectMethod === 'state') {
            const firstArg = subject.arguments[0];
            const expected = current.arguments[0];
            if (firstArg) {
              const variants = resolveStateHandleSemantics(firstArg, scope).flatMap((semantic) => {
                const proved = resolveStateEqVariant(semantic, expected, scope);
                if (proved) return [proved];
                const comparison = expected && unwrapTransparent(expected);
                if (!comparison || !ts.isIdentifier(comparison)) return [];
                const inventory = resolveExpression(comparison, scope);
                if (!inventory.compoundRowInventory) return [];
                // A compound row can retain literal CSS requirements without
                // proving its mutable leaves. Preserve each known comparison
                // beside that row's known intents; never change `single`, the
                // State capability, or the ordinary finite-row proof.
                return (inventory.strings ?? [])
                  .map((text) =>
                    resolveStateEqVariant(semantic, ts.factory.createStringLiteral(text), scope)
                  )
                  .filter((variant): variant is string => Boolean(variant));
              });
              if (variants.length > 0) groups.push([...new Set(variants)]);
              else if (selectedConditions.size > 0) state.incompleteAlternative = true;
            }
            return;
          }

          if (subjectMethod === 'meta') {
            const key = subject.arguments[0];
            const value = current.arguments[0];
            if (
              key &&
              value &&
              ts.isStringLiteralLike(key) &&
              ts.isStringLiteralLike(value) &&
              key.text === 'colorScheme' &&
              value.text === 'dark'
            ) {
              groups.push(['dark']);
            } else if (selectedConditions.size > 0) state.incompleteAlternative = true;
          }
        }
      }
    }

    ts.forEachChild(current, visit);
  }
}

function resolveStateHandleSemantic(node: ts.Node, scope: CollectorScope): string | null {
  // `w.state(checked!)` and its `as`/parenthesized equivalents name the same
  // handle as the bare identifier.
  if (
    ts.isNonNullExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node)
  ) {
    return resolveStateHandleSemantic(node.expression, scope);
  }
  if (ts.isIdentifier(node)) return bindingSemantics(lookup(node.text, scope))[0] ?? null;
  return readMemberSemantics(node, scope)[0] ?? null;
}

/**
 * `buildSemanticVariant` takes a native variant only for a true comparison, so
 * every other comparison falls back to the attribute the same binding carries.
 */
const NATIVE_VARIANT_ATTRIBUTES = Object.freeze({
  hover: 'data-[hovered]',
  active: 'data-[pressed]',
});

/** Every semantic a `w.state(x)` argument may stand for. */
function resolveStateHandleSemantics(node: ts.Node, scope: CollectorScope): string[] {
  const inner = unwrapTransparent(node);
  if (ts.isIdentifier(inner)) {
    const semantics = bindingSemantics(lookup(inner.text, scope));
    if (semantics.length > 0) return semantics;
  }
  if (ts.isCallExpression(inner)) {
    const resolved = resolveExpression(inner, scope);
    const semantics = bindingSemantics(resolved);
    if (semantics.length > 0) return semantics;
  }
  // A source that covers the member but cannot prove it does not hand the
  // member to the local map: the local map is what a write left behind, and
  // the source is what the runtime holds. This is the same guard the member
  // resolution uses, and the source-uncovered path keeps the local map, as it
  // always did.
  const source = sourceSummaryValue(inner, scope);
  if (source && source.semanticMap === null) return freshLocalMemberSemantics(inner, scope);
  const members = readMemberSemantics(inner, scope);
  if (members.length > 0) return members;
  const single = resolveStateHandleSemantic(node, scope);
  return single ? [single] : [];
}

function resolveStateEqVariant(
  semantic: string | null | undefined,
  expected: ts.Expression | undefined,
  scope: CollectorScope
): string | null {
  if (!semantic) return null;
  if (!expected) return null;
  if (expected.kind === ts.SyntaxKind.TrueKeyword) return semantic;
  const attribute = officialEntry(NATIVE_VARIANT_ATTRIBUTES, semantic) ?? semantic;
  if (expected.kind === ts.SyntaxKind.FalseKeyword) return negateDataVariant(attribute);
  const expectedText = ts.isStringLiteralLike(expected)
    ? expected.text
    : ts.isIdentifier(expected)
      ? resolveExpression(expected, scope).single
      : null;
  if (expectedText !== null) {
    const match = attribute.match(/^data-\[([a-zA-Z0-9-]+)\]$/);
    if (!match || !/^[a-zA-Z0-9_-]+$/.test(expectedText)) return null;
    return `data-[${match[1]}=${expectedText}]`;
  }
  // `number.discrete` bindings lower by stringifying the literal, the same way
  // enum and string bindings do.
  const numeric = signedNumericText(expected);
  if (numeric !== null) {
    const match = attribute.match(/^data-\[([a-zA-Z0-9-]+)\]$/);
    if (!match) return null;
    return `data-[${match[1]}=${numeric}]`;
  }
  return null;
}

/** `-1` parses as a prefix unary expression rather than a numeric literal. */
function signedNumericText(node: ts.Node): string | null {
  // The runtime lowers with `String(literal)`, so the canonical value is what
  // the selector must carry — `-0` projects as `0`, not `-0`.
  const canonical = (value: number): string | null =>
    Number.isFinite(value) ? String(value) : null;
  if (ts.isNumericLiteral(node)) return canonical(Number(node.text));
  if (
    ts.isPrefixUnaryExpression(node) &&
    (node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(node.operand)
  ) {
    const magnitude = Number(node.operand.text);
    return canonical(node.operator === ts.SyntaxKind.MinusToken ? -magnitude : magnitude);
  }
  return null;
}

function negateDataVariant(variant: string): string | null {
  const match = variant.match(/^data-\[([a-zA-Z0-9-]+)\]$/);
  return match ? `not-[data-${match[1]}]` : null;
}

function isNegativeDataVariant(variant: string): boolean {
  return /^not-\[data-[a-zA-Z0-9-]+\]$/.test(variant);
}

function assignIdentifierBinding(
  node: ts.BinaryExpression,
  left: ts.Identifier,
  scope: CollectorScope,
  exposures: ExposureMap | undefined
): void {
  const name = left.text;
  const owner = findDeclaringScope(scope, name) ?? scope;
  const previous = owner.bindings.get(name);
  const binding = applyExposure(name, resolveBinding(node.right, scope), owner, exposures);
  const kept = bindingSemantics(previous).filter((candidate) => candidate !== binding.semantic);
  const uncertain =
    isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
    isDeferredWrite(node, enclosingFunction(owner.node));
  let next = binding;
  if (uncertain && !bindingHasStatePath(previous)) {
    next = { ...next, unknownAlternative: true };
  }
  if (uncertain && kept.length > 0) {
    next = { ...next, alternatives: [...new Set([...(next.alternatives ?? []), ...kept])] };
  }
  if (uncertain && previous) {
    const strings = [...new Set([...next.strings, ...previous.strings])];
    next = {
      ...next,
      strings,
      single: strings.length === 1 && !next.unknownAlternative ? strings[0] : null,
      tokenGraph: tokenUnion([next.tokenGraph, previous.tokenGraph]),
    };
  }
  if (uncertain && previous && (previous.semanticMap || previous.containers)) {
    const held = [...(next.containers ?? [next]), ...(previous.containers ?? [previous])];
    next = { ...next, containers: [...new Set(held)] };
    if (next.semanticMap || previous.semanticMap) {
      const semanticMap: SemanticMap = new Map(next.semanticMap ?? []);
      for (const [key, value] of previous.semanticMap ?? []) {
        const existing = semanticMap.get(key);
        const values = [
          ...(existing ? (Array.isArray(existing) ? existing : [existing]) : []),
          ...(Array.isArray(value) ? value : [value]),
        ];
        const unique = [...new Set(values.filter(Boolean))];
        if (unique.length === 1) semanticMap.set(key, unique[0]);
        else if (unique.length > 1) semanticMap.set(key, unique);
      }
      next = { ...next, semanticMap };
    }
  }
  const nextSourceValues = sourceValueCandidates(next);
  const previousSourceValues = sourceValueCandidates(previous);
  if (uncertain && nextSourceValues.length > 0 && previousSourceValues.length > 0) {
    const sourceValues = [...new Set([...nextSourceValues, ...previousSourceValues])];
    next = { ...next, sourceValue: sourceValues[0], sourceValues };
  } else if (nextSourceValues.length > 1) {
    next = { ...next, sourceValue: nextSourceValues[0], sourceValues: nextSourceValues };
  }
  if (next.bindingNode) next = { ...next, bindingNode: node };
  rememberLocalContainerSemantics(next);
  owner.bindings.set(name, next);
}

function collectTwTokens(node: ts.Node, scope: CollectorScope, exposures: ExposureMap): string[] {
  const found = new Set<string>();

  visit(node, scope);
  return Array.from(found);

  function visit(current: ts.Node, currentScope: CollectorScope): void {
    if (createsScope(current)) {
      const nextScope = createScope(currentScope, current);
      if (ts.isFunctionLike(current)) {
        for (const parameter of current.parameters) shadowBindingPattern(nextScope, parameter.name);
      }
      if (ts.isCatchClause(current) && current.variableDeclaration) {
        shadowBindingPattern(nextScope, current.variableDeclaration.name);
      }
      if (hasStatements(current)) {
        for (const stmt of current.statements) {
          if (ts.isVariableStatement(stmt)) {
            const owner = isVarList(stmt.declarationList) ? functionScope(nextScope) : nextScope;
            for (const decl of stmt.declarationList.declarations) {
              registerDeclaration(decl, owner, exposures);
              if (decl.initializer) visit(decl.initializer, nextScope);
            }
            continue;
          }
          visit(stmt, nextScope);
        }
        return;
      }
      ts.forEachChild(current, (child) => visit(child, nextScope));
      return;
    }

    if (
      ts.isBinaryExpression(current) &&
      current.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(current.left)
    ) {
      visit(current.right, currentScope);
      assignIdentifierBinding(current, current.left, currentScope, exposures);
      return;
    }

    if (ts.isCallExpression(current) && isFeedbackStyleUseCall(current)) {
      for (const arg of current.arguments) {
        const value = resolveExpression(arg, currentScope);
        for (const token of value.strings.flatMap(splitTokens)) found.add(token);
      }
    }

    ts.forEachChild(current, (child) => visit(child, currentScope));
  }
}

function isPropertyNamed(node: ts.Node, name: string): boolean {
  return ts.isPropertyAccessExpression(node) && node.name.text === name;
}

function isPropertyAccessChain(node: ts.Node, names: readonly string[]): boolean {
  let current: ts.Node = node;
  for (let i = names.length - 1; i >= 0; i -= 1) {
    if (!ts.isPropertyAccessExpression(current) || current.name.text !== names[i]) return false;
    current = current.expression;
  }
  return ts.isIdentifier(current);
}

function getPropertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  return null;
}

function splitTokens(value: string): string[] {
  return value
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function emptyValue(): ValueBinding {
  return { strings: [], single: null, map: null, semanticMap: null, semantic: null };
}

function asStringValue(strings: string[]): ValueBinding {
  return {
    strings,
    single: strings.length === 1 ? strings[0] : null,
    map: null,
    semanticMap: null,
    semantic: null,
  };
}

function asMapValue(map: Map<string, string[]>): ValueBinding {
  const strings: string[] = [];
  for (const values of map.values()) strings.push(...values);
  return {
    strings,
    single: null,
    map,
    semanticMap: null,
    semantic: null,
  };
}

function asSemanticValue(semantic: string | null): ValueBinding {
  return {
    strings: [],
    single: null,
    map: null,
    semanticMap: null,
    semantic,
  };
}

function asSemanticMapValue(semanticMap: SemanticMap): ValueBinding {
  return {
    strings: [],
    single: null,
    map: null,
    semanticMap,
    semantic: null,
  };
}

function scriptKindForFile(file: string): ts.ScriptKind {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.jsx') return ts.ScriptKind.JSX;
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/**
 * Every file the token extractor reads under a root. Exported so a coverage
 * scan can walk the same set instead of keeping its own narrower glob.
 */
export async function collectSourceFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === 'dist' ||
        entry.name.startsWith('dist.') ||
        entry.name === 'test' ||
        entry.name === 'node_modules'
      )
        continue;
      out.push(...(await collectSourceFiles(fullPath)));
      continue;
    }
    if (
      entry.isFile() &&
      /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(entry.name) &&
      !/\.d\.[cm]?ts$/i.test(entry.name)
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

// A primitive copied out of an array keeps its actual read origin through
// aliases/import clones/helper arguments. No entry-specific verdict is cached
// here: the consuming literal-loop snapshot supplies its own runtime graph.
const tokenRowReads = new WeakMap<TokenGraph, Set<ts.Node>>();

function tokenRowReadDependencies(
  graph: TokenGraph | undefined,
  includeMembers = false,
  seen = new Set<TokenGraph>()
): ts.Node[] {
  if (!graph || seen.has(graph)) return [];
  seen.add(graph);
  return [
    ...new Set([
      ...(tokenRowReads.get(graph) ?? []),
      ...(graph.kind === 'union'
        ? graph.items.flatMap((item) => tokenRowReadDependencies(item, includeMembers, seen))
        : includeMembers && isTokenContainerGraph(graph)
          ? [...graph.members.values(), graph.unknownMember].flatMap((item) =>
              tokenRowReadDependencies(item, true, seen)
            )
          : []),
    ]),
  ];
}

function withTokenRowReads<T extends TokenGraph>(graph: T, reads?: Iterable<ts.Node>): T;
function withTokenRowReads(
  graph: TokenGraph | undefined,
  reads?: Iterable<ts.Node>
): TokenGraph | undefined;
function withTokenRowReads(
  graph: TokenGraph | undefined,
  reads: Iterable<ts.Node> = []
): TokenGraph | undefined {
  if (!graph) return graph;
  const previous = tokenRowReads.get(graph);
  const next = new Set([...(previous ?? []), ...reads]);
  if (!next.size || (previous && next.size === previous.size)) return graph;
  // Containers must retain identity for the existing mutation tracker. A
  // scalar copy must not add a later array dependency to its original value.
  const result = isTokenContainerGraph(graph) ? graph : { ...graph };
  tokenRowReads.set(result, next);
  return result;
}

function tokenArrayReadDependencies(expression: ts.Node | null | undefined): ts.Node[] {
  if (!expression) return [];
  let root = unwrapTransparent(expression);
  while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root))
    root = unwrapTransparent(root.expression);
  const literal = (input: ts.Node): boolean => {
    const value = unwrapTransparent(input);
    if (
      ts.isStringLiteralLike(value) ||
      ts.isNumericLiteral(value) ||
      value.kind === ts.SyntaxKind.TrueKeyword ||
      value.kind === ts.SyntaxKind.FalseKeyword ||
      value.kind === ts.SyntaxKind.NullKeyword
    )
      return true;
    if (ts.isArrayLiteralExpression(value)) return value.elements.every(literal);
    if (ts.isObjectLiteralExpression(value))
      return value.properties.every(
        (property) =>
          ts.isPropertyAssignment(property) &&
          !ts.isComputedPropertyName(property.name) &&
          literal(property.initializer)
      );
    return false;
  };
  // A fresh outer array can still borrow an inner shared array (`[ROWS][0]`).
  // Only a complete literal-value tree has no shared binding to prove. Keep
  // ordinary literal tuples; unknown values and parameter patterns fail closed.
  return ts.isArrayLiteralExpression(root) && literal(root) ? [] : [expression];
}

// Token inventory is not a hook/state proof. Unknown alternatives keep known
// CSS requirements, but never certify a singleton semantic name.
function tokenUnion(values: readonly (TokenGraph | undefined)[]): TokenGraph {
  const items: TokenGraph[] = [];
  const seen = new Set<TokenGraph | null | undefined>();
  const rowReads = new Set<ts.Node>();
  let stringGraph: TokenStringGraph | undefined;
  let stringIndex: number | undefined;
  let stringValues: Set<string> | undefined;
  let stringsChanged = false;
  let fragmentGraph: TokenFragmentsGraph | undefined;
  let fragmentIndex: number | undefined;
  let fragmentPaths: Map<string, Array<string | null>> | undefined;
  let fragmentsChanged = false;
  for (const value of values) {
    for (const read of tokenRowReadDependencies(value)) rowReads.add(read);
    const alternatives = value?.kind === 'union' ? value.items : null;
    const length = alternatives ? alternatives.length : 1;
    for (let index = 0; index < length; index++) {
      const item = alternatives ? alternatives[index] : value;
      // Immutable token alternatives describe values, not distinct runtime
      // containers. Replaying an assignment of the same value adds no branch.
      // Object/array identities stay distinct because their aliases can mutate.
      const identity =
        !item || item.kind === 'unknown' ? null : item.kind === 'noop' ? undefined : item;
      if (seen.has(identity)) continue;
      seen.add(identity);
      if (item?.kind === 'string') {
        if (!stringGraph) {
          stringGraph = item;
          stringIndex = items.length;
          items.push(item);
        } else {
          if (!stringValues) {
            stringValues = new Set(stringGraph.values);
            stringsChanged = stringValues.size !== stringGraph.values.length;
          }
          for (const entry of item.values) {
            if (stringValues.has(entry)) continue;
            stringValues.add(entry);
            stringsChanged = true;
          }
        }
        continue;
      }
      if (item?.kind === 'fragments') {
        if (!fragmentGraph) {
          fragmentGraph = item;
          fragmentIndex = items.length;
          items.push(item);
        } else {
          if (!fragmentPaths) {
            fragmentPaths = new Map();
            for (const parts of fragmentGraph.paths)
              fragmentPaths.set(JSON.stringify(parts), parts);
            fragmentsChanged = fragmentPaths.size !== fragmentGraph.paths.length;
          }
          for (const parts of item.paths) {
            const key = JSON.stringify(parts);
            if (fragmentPaths.has(key)) continue;
            fragmentPaths.set(key, parts);
            fragmentsChanged = true;
          }
        }
        continue;
      }
      items.push(item ?? { kind: 'unknown' });
    }
  }
  if (stringsChanged && stringIndex !== undefined && stringValues)
    items[stringIndex] = { kind: 'string', values: [...stringValues] };
  if (fragmentsChanged && fragmentIndex !== undefined && fragmentPaths)
    items[fragmentIndex] = { kind: 'fragments', paths: [...fragmentPaths.values()] };
  return withTokenRowReads(items.length === 1 ? items[0] : { kind: 'union', items }, rowReads);
}

function tokenStrings(graph: TokenGraph | undefined, seen = new Set<TokenGraph>()): string[] {
  if (!graph || seen.has(graph)) return [];
  seen.add(graph);
  if (graph.kind === 'string') return graph.values;
  if (graph.kind === 'fragments') return fragmentInventory(graph.paths);
  if (graph.kind === 'union') return graph.items.flatMap((item) => tokenStrings(item, seen));
  if (isTokenContainerGraph(graph))
    return [...graph.members.values(), graph.unknownMember].flatMap((item) =>
      tokenStrings(item, seen)
    );
  return [];
}

function finiteTokenStrings(graph: TokenGraph | undefined): string[] | null {
  if (graph?.kind === 'string') return graph.values;
  if (graph?.kind === 'union') {
    const values = graph.items.map(finiteTokenStrings);
    return values.every((entry): entry is string[] => entry !== null)
      ? [...new Set(values.flat())]
      : null;
  }
  return null;
}

function cloneTokenGraph(graph: TokenGraph, copies: Map<TokenGraph, TokenGraph>): TokenGraph;
function cloneTokenGraph(
  graph: TokenGraph | undefined,
  copies: Map<TokenGraph, TokenGraph>
): TokenGraph | undefined;
function cloneTokenGraph(
  graph: TokenGraph | undefined,
  copies: Map<TokenGraph, TokenGraph>
): TokenGraph | undefined {
  if (!graph) return graph;
  const cached = copies.get(graph);
  if (cached) return cached;
  let copy: TokenGraph;
  if (graph.kind === 'object' || graph.kind === 'array') {
    const containerCopy: TokenContainerGraph = {
      kind: graph.kind,
      members: new Map(),
      complete: graph.complete,
    };
    copy = containerCopy;
    copies.set(graph, copy);
    for (const [key, child] of graph.members)
      containerCopy.members.set(key, cloneTokenGraph(child, copies));
    if (graph.unknownMember)
      containerCopy.unknownMember = cloneTokenGraph(graph.unknownMember, copies);
  } else if (graph.kind === 'union') {
    const unionCopy: TokenUnionGraph = { kind: 'union', items: [] };
    copy = unionCopy;
    copies.set(graph, copy);
    unionCopy.items = graph.items.map((child) => cloneTokenGraph(child, copies));
  } else if (graph.kind === 'string') {
    copy = { kind: 'string', values: [...graph.values] };
    copies.set(graph, copy);
  } else if (graph.kind === 'fragments') {
    copy = { kind: 'fragments', paths: graph.paths.map((parts) => [...parts]) };
    copies.set(graph, copy);
  } else {
    copy = { ...graph };
    copies.set(graph, copy);
  }
  const reads = tokenRowReads.get(graph);
  if (reads) tokenRowReads.set(copy, new Set(reads));
  return copy;
}

function tokenMember(
  graph: TokenGraph | undefined,
  keys: readonly string[] | null,
  readExpression: ts.Node | null = null
): TokenGraph {
  if (graph?.kind === 'union')
    return withTokenRowReads(
      tokenUnion(graph.items.map((item) => tokenMember(item, keys, readExpression))),
      tokenRowReadDependencies(graph)
    );
  if (!isTokenContainerGraph(graph)) return { kind: 'unknown' };
  // Incomplete keys are not a finite proof: retain all known members plus the
  // unknown branch. This cannot become `.single`, even with one known member.
  const selected = !keys
    ? tokenUnion([...graph.members.values(), graph.unknownMember, { kind: 'unknown' }])
    : tokenUnion(
        keys.map(
          (key) => graph.members.get(key) ?? tokenUnion([graph.unknownMember, { kind: 'unknown' }])
        )
      );
  return withTokenRowReads(selected, [
    ...tokenRowReadDependencies(graph),
    ...(graph.kind === 'array' ? tokenArrayReadDependencies(readExpression) : []),
  ]);
}

function tokenIndexKeys(expression: ts.Node, scope: CollectorScope): string[] | null {
  const node = unwrapTransparent(expression);
  if (ts.isNumericLiteral(node)) return [String(Number(node.text))];
  return finiteTokenStrings(evaluateTokenGraph(node, scope));
}

function tokenPropertyKeys(
  name: ts.PropertyName | ts.BindingName,
  scope: CollectorScope
): string[] | null {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
    return [name.text];
  return ts.isComputedPropertyName(name) ? tokenIndexKeys(name.expression, scope) : null;
}

// Compose possible string values separately from complete CSS-token islands.
// An opaque interpolation cannot certify a value or concatenate a partial CSS
// fragment, but surrounding whitespace-delimited tokens remain requirements.
function tokenStringPaths(graph: TokenGraph | undefined): Array<Array<string | null>> {
  if (graph?.kind === 'string') return graph.values.map((value) => [value]);
  if (graph?.kind === 'fragments') return graph.paths;
  if (graph?.kind === 'union') return graph.items.flatMap(tokenStringPaths);
  return [[null]];
}

function fragmentInventory(paths: readonly (readonly (string | null)[])[]): string[] {
  const inventory: string[] = [];
  for (const path of paths) {
    const chunks = [''];
    for (const part of path) {
      if (part === null) chunks.push('');
      else chunks[chunks.length - 1] += part;
    }
    chunks.forEach((chunk, index) => {
      if (index > 0) chunk = chunk.replace(/^\S*/, '');
      if (index < chunks.length - 1) chunk = chunk.replace(/\S*$/, '');
      if (chunk.trim()) inventory.push(chunk.trim());
    });
  }
  return [...new Set(inventory)];
}

function composeTokenStrings(parts: readonly (TokenGraph | undefined)[]): TokenGraph {
  let paths: Array<Array<string | null>> = [[]];
  for (const part of parts) {
    const choices = tokenStringPaths(part);
    paths = paths.flatMap((path) => choices.map((choice) => [...path, ...choice]));
  }
  const known = paths.filter((path) => !path.includes(null)).map((path) => path.join(''));
  const opaque = paths.filter((path) => path.includes(null));
  const result: TokenGraph[] = [{ kind: 'string', values: [...new Set(known)] }];
  if (opaque.length) result.push({ kind: 'fragments', paths: opaque });
  return withTokenRowReads(
    tokenUnion(result),
    parts.flatMap((part) => tokenRowReadDependencies(part))
  );
}

function tokenJoinSeparator(
  node: ts.CallExpression,
  scope: CollectorScope
): TokenGraph | undefined {
  if (node.arguments.length > 1) return undefined;
  if (node.arguments.length === 0) return { kind: 'string', values: [','] };
  const argument = unwrapTransparent(node.arguments[0]);
  // Do not pre-evaluate an argument that could mutate the captured receiver.
  if (!ts.isStringLiteralLike(argument) && !ts.isIdentifier(argument)) return undefined;
  const graph = evaluateTokenGraph(argument, scope);
  return finiteTokenStrings(graph) ? graph : undefined;
}

function tokenJoinArray(array: TokenGraph | undefined): array is TokenArrayGraph {
  return Boolean(
    array?.kind === 'array' &&
    array.complete &&
    !array.members.has('join') &&
    !array.unknownMember &&
    [...array.members.keys()].every((key, index) => key === String(index))
  );
}

function provenTokenJoin(
  node: ts.CallExpression,
  scope: CollectorScope,
  receiver: TokenGraph | undefined
): boolean {
  return (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'join' &&
    tokenJoinArray(receiver) &&
    !!tokenJoinSeparator(node, scope) &&
    [...receiver.members.values()].every((value) => finiteTokenStrings(value) !== null)
  );
}

/** A native includes call reads a closed primitive list. The shared lifetime
 * proof also checks authored intrinsic access across this entry's module graph;
 * a receiver-only check cannot exclude an Array.prototype override. */
function provenTokenIncludes(
  node: ts.CallExpression,
  scope: CollectorScope,
  receiver: TokenGraph | undefined
): boolean {
  const callee = unwrapTransparent(node.expression);
  return (
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'includes' &&
    !callee.questionDotToken &&
    !node.questionDotToken &&
    node.arguments.length === 1 &&
    !node.arguments.some(ts.isSpreadElement) &&
    receiver?.kind === 'array' &&
    receiver.complete &&
    !receiver.unknownMember &&
    [...receiver.members.keys()].every((key, index) => key === String(index)) &&
    [...receiver.members.values()].every((value) => finiteTokenStrings(value) !== null) &&
    scope.finiteRowsStayClosed?.(callee.expression, scope.tokenRowArgumentOrigins) === true
  );
}

function evaluateTokenGraph(expression: ts.Node, scope: CollectorScope): TokenGraph | undefined {
  const node = unwrapTransparent(expression);
  const snapshot = scope.expressionSnapshots?.get(expression);
  if (snapshot?.tokenGraph) return snapshot.tokenGraph;
  if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return { kind: 'string', values: [node.text] };
  if (
    node.kind === ts.SyntaxKind.NullKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    ts.isNumericLiteral(node)
  )
    return { kind: 'noop' };
  if (ts.isIdentifier(node)) return lookup(node.text, scope).tokenGraph;
  if (ts.isConditionalExpression(node))
    return tokenUnion([
      evaluateTokenGraph(node.whenTrue, scope),
      evaluateTokenGraph(node.whenFalse, scope),
    ]);
  if (ts.isTemplateExpression(node)) {
    const parts: Array<TokenGraph | undefined> = [{ kind: 'string', values: [node.head.text] }];
    for (const span of node.templateSpans) {
      parts.push(evaluateTokenGraph(span.expression, scope));
      parts.push({ kind: 'string', values: [span.literal.text] });
    }
    return composeTokenStrings(parts);
  }
  if (ts.isArrayLiteralExpression(node)) {
    const members = new Map<string, TokenGraph>();
    let index = 0;
    let complete = true;
    for (const element of node.elements) {
      if (ts.isSpreadElement(element)) {
        const spread = evaluateTokenGraph(element.expression, scope);
        if (spread?.kind === 'array' && spread.complete) {
          for (const value of spread.members.values())
            members.set(
              String(index++),
              withTokenRowReads(value, [
                ...tokenRowReadDependencies(spread),
                ...tokenArrayReadDependencies(element.expression),
              ])
            );
        } else {
          complete = false;
          members.set(String(index++), spread ?? { kind: 'unknown' });
        }
      } else
        members.set(
          String(index++),
          ts.isOmittedExpression(element)
            ? { kind: 'unknown' }
            : (evaluateTokenGraph(element, scope) ?? { kind: 'unknown' })
        );
    }
    if (!complete) {
      for (const [key, value] of members)
        members.set(key, tokenUnion([value, { kind: 'unknown' }]));
    }
    return { kind: 'array', members, complete };
  }
  if (ts.isObjectLiteralExpression(node)) {
    const members = new Map<string, TokenGraph>();
    const rowReads = new Set<ts.Node>();
    let unknownMember: TokenGraph | undefined;
    let complete = true;
    const spreadInto = (graph: TokenGraph | undefined): void => {
      for (const read of tokenRowReadDependencies(graph)) rowReads.add(read);
      if (graph?.kind === 'noop') return;
      if (graph?.kind === 'object') {
        if (!graph.complete) {
          for (const [key, value] of members)
            members.set(key, tokenUnion([value, graph.unknownMember, { kind: 'unknown' }]));
        }
        for (const [key, value] of graph.members) members.set(key, value);
        complete &&= graph.complete;
        if (graph.unknownMember) unknownMember = tokenUnion([unknownMember, graph.unknownMember]);
        return;
      }
      if (graph?.kind === 'union') {
        const alternatives = graph.items;
        const keys = new Set([
          ...members.keys(),
          ...alternatives.flatMap((item) =>
            isTokenContainerGraph(item) ? [...item.members.keys()] : []
          ),
        ]);
        for (const key of keys) {
          members.set(
            key,
            tokenUnion(
              alternatives.map((item) => {
                const container = isTokenContainerGraph(item) ? item : undefined;
                return (
                  container?.members.get(key) ??
                  (item.kind === 'noop' || container?.complete
                    ? (members.get(key) ?? { kind: 'unknown' })
                    : tokenUnion([members.get(key), container?.unknownMember, { kind: 'unknown' }]))
                );
              })
            )
          );
        }
        if (
          alternatives.every(
            (item) => item?.kind === 'noop' || (item?.kind === 'object' && item.complete)
          )
        )
          return;
      }
      // An opaque spread may overwrite every existing key. Keep inventory but
      // invalidate exactness; later definite properties can restore one key.
      complete = false;
      for (const [key, value] of members)
        members.set(key, tokenUnion([value, { kind: 'unknown' }]));
    };
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        spreadInto(evaluateTokenGraph(property.expression, scope));
        continue;
      }
      if (property.name && ts.isComputedPropertyName(property.name))
        for (const read of tokenRowReadDependencies(
          evaluateTokenGraph(property.name.expression, scope)
        ))
          rowReads.add(read);
      if (
        ts.isMethodDeclaration(property) ||
        ts.isGetAccessorDeclaration(property) ||
        ts.isSetAccessorDeclaration(property)
      ) {
        const keys = tokenPropertyKeys(property.name, scope);
        if (keys?.length === 1) members.set(keys[0], { kind: 'unknown' });
        else {
          complete = false;
          for (const key of keys ?? members.keys())
            members.set(key, tokenUnion([members.get(key), { kind: 'unknown' }]));
        }
        continue;
      }
      if (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) {
        const keys = tokenPropertyKeys(property.name, scope);
        const value = evaluateTokenGraph(
          ts.isPropertyAssignment(property) ? property.initializer : property.name,
          scope
        ) ?? { kind: 'unknown' };
        if (keys?.length === 1) members.set(keys[0], value);
        else {
          complete = false;
          if (!keys) unknownMember = tokenUnion([unknownMember, value]);
          for (const key of keys ?? members.keys())
            members.set(key, tokenUnion([members.get(key), value]));
        }
      }
    }
    return withTokenRowReads({ kind: 'object', members, complete, unknownMember }, rowReads);
  }
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    const graph = evaluateTokenGraph(node.expression, scope);
    if (!graph) return undefined;
    const keys = ts.isPropertyAccessExpression(node)
      ? [node.name.text]
      : node.argumentExpression
        ? tokenIndexKeys(node.argumentExpression, scope)
        : null;
    return withTokenRowReads(
      tokenMember(graph, keys, node.expression),
      ts.isElementAccessExpression(node) && node.argumentExpression
        ? tokenRowReadDependencies(evaluateTokenGraph(node.argumentExpression, scope))
        : []
    );
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'join'
  ) {
    const array = evaluateTokenGraph(node.expression.expression, scope);
    // Only model a proven array with its original join; an own member/write
    // can replace the method, and incomplete arrays have unknown positions.
    if (!tokenJoinArray(array)) return { kind: 'unknown' };
    const separator = tokenJoinSeparator(node, scope);
    if (!separator) return { kind: 'unknown' };
    const parts: TokenGraph[] = [];
    let index = 0;
    for (const value of array.members.values()) {
      if (index++) parts.push(separator);
      parts.push(value);
    }
    return withTokenRowReads(composeTokenStrings(parts), [
      ...tokenRowReadDependencies(array),
      ...tokenArrayReadDependencies(node.expression.expression),
    ]);
  }
  if (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'tw'
  )
    return tokenUnion(node.arguments.map((arg) => evaluateTokenGraph(arg, scope)));
  return undefined;
}

function withTokenGraph(value: ValueBinding, graph: TokenGraph | undefined): ValueBinding {
  if (!graph) return value;
  rememberLocalContainerSemantics(value, graph);
  const finite = finiteTokenStrings(graph);
  const strings = [...new Set(tokenStrings(graph))];
  // Preserve the old array join representation and semantic metadata. Nested
  // token objects never manufacture a state/expose/Rule proof.
  // Identifier resolution returns the actual scope binding. Keep that identity:
  // the existing semantic member-write tracker installs maps/proofs on it.
  // Copying here would mutate only a temporary wrapper and lose later writes.
  if (graph.kind === 'array') return Object.assign(value, { tokenGraph: graph, single: null });
  return Object.assign(value, {
    tokenGraph: graph,
    strings,
    single: finite?.length === 1 && !value.unknownAlternative ? finite[0] : null,
  });
}

function writeTokenMember(
  target: ts.Node,
  right: TokenGraph | undefined,
  scope: CollectorScope,
  uncertain: boolean,
  remove = false
): void {
  const node = unwrapTransparent(target);
  if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return;
  const graph = evaluateTokenGraph(node.expression, scope);
  const keys = ts.isPropertyAccessExpression(node)
    ? [node.name.text]
    : node.argumentExpression
      ? tokenIndexKeys(node.argumentExpression, scope)
      : null;
  const targets = graph?.kind === 'union' ? graph.items : [graph];
  for (const item of targets) {
    if (!isTokenContainerGraph(item)) continue;
    if (ts.isElementAccessExpression(node) && node.argumentExpression)
      withTokenRowReads(
        item,
        tokenRowReadDependencies(evaluateTokenGraph(node.argumentExpression, scope))
      );
    if (
      item.kind === 'array' &&
      (remove || !keys || keys.some((key) => !/^(0|[1-9]\d*)$/.test(key) || !item.members.has(key)))
    )
      item.complete = false;
    for (const key of keys ?? [...item.members.keys()]) {
      const prior = item.members.get(key);
      const next: TokenGraph = right ?? { kind: 'unknown' };
      if (!uncertain && keys?.length === 1 && targets.length === 1) {
        if (remove) item.members.delete(key);
        else item.members.set(key, next);
      } else item.members.set(key, tokenUnion([prior, next]));
    }
    if (!keys) {
      item.complete = false;
      if (!remove) item.unknownMember = tokenUnion([item.unknownMember, right]);
    }
  }
}

function containsTokenGraph(
  graph: TokenGraph | undefined,
  target: TokenGraph,
  seen?: Set<TokenGraph>
): boolean {
  if (!graph) return false;
  if (graph === target) return true;
  if (graph.kind === 'union') {
    if (!graph.items.length) return false;
    seen ??= new Set();
    if (seen.has(graph)) return false;
    seen.add(graph);
    for (const child of graph.items) {
      if (containsTokenGraph(child, target, seen)) return true;
    }
    return false;
  }
  if (!isTokenContainerGraph(graph)) return false;
  if (!graph.members.size && !graph.unknownMember) return false;
  seen ??= new Set();
  if (seen.has(graph)) return false;
  seen.add(graph);
  for (const child of graph.members.values()) {
    if (containsTokenGraph(child, target, seen)) return true;
  }
  return containsTokenGraph(graph.unknownMember, target, seen);
}

function taintTokenGraph(graph: TokenGraph | undefined, seen = new Set<TokenGraph>()): void {
  if (!graph || seen.has(graph)) return;
  seen.add(graph);
  if (graph.kind === 'union') {
    for (const item of graph.items) taintTokenGraph(item, seen);
  } else if (isTokenContainerGraph(graph)) {
    graph.complete = false;
    for (const [key, value] of graph.members) {
      taintTokenGraph(value, seen);
      graph.members.set(key, tokenUnion([value, { kind: 'unknown' }]));
    }
  }
}

function applyTokenCallMutation(
  node: ts.CallExpression,
  scope: CollectorScope,
  arguments_: readonly (TokenGraph | undefined)[],
  receiver: TokenGraph | undefined,
  readsOnly: boolean,
  mutation: HookSourceCallMutation,
  authoredProducer: boolean
): void {
  if (authoredProducer) return;
  // Preserve token inventory walking, but do not execute a provably unused
  // private body's calls against the semantic maps of its outer owner.
  const withdrawSemantics = !insideUnreferencedPrivateFunction(node, scope);
  if (mutation.kind === 'copy') {
    const target = arguments_[mutation.target];
    if (target?.kind !== 'object') {
      if (withdrawSemantics) withdrawLocalContainerSemantics(target, false);
      taintTokenGraph(target);
      return;
    }
    const uncertain =
      isConditionallyReached(node, scope.definitelyReachedLogicalAssignments) ||
      isDeferredWrite(
        node,
        enclosingFunction(scopeOwningValue({ tokenGraph: target }, scope)?.node)
      );
    for (const index of mutation.sources) {
      const source = arguments_[index];
      withTokenRowReads(target, tokenRowReadDependencies(source));
      if (source?.kind === 'noop') continue;
      const alternatives = source?.kind === 'union' ? source.items : [source];
      const sources = alternatives.filter(
        (item): item is TokenObjectGraph => item?.kind === 'object'
      );
      const proven = alternatives.every(
        (item) => item?.kind === 'noop' || (item?.kind === 'object' && item.complete)
      );
      if (!proven) {
        if (withdrawSemantics) withdrawLocalContainerSemantics(target, false);
        taintTokenGraph(target);
      }
      const keys = new Set(sources.flatMap((item) => [...item.members.keys()]));
      // A copy can replace outer members, not mutate an earlier captured child.
      // Token values cannot manufacture replacement State provenance.
      if (withdrawSemantics) withdrawLocalContainerSemantics(target, false, keys);
      for (const key of keys) {
        const values = alternatives.map((item) => {
          const container = isTokenContainerGraph(item) ? item : undefined;
          return (
            container?.members.get(key) ??
            (item?.kind === 'noop' || container?.complete ? target.members.get(key) : undefined)
          );
        });
        const value = tokenUnion(values);
        target.members.set(key, uncertain ? tokenUnion([target.members.get(key), value]) : value);
      }
      for (const item of sources) {
        if (item.unknownMember)
          target.unknownMember = tokenUnion([target.unknownMember, item.unknownMember]);
      }
    }
    return;
  }
  if (!readsOnly) {
    if (withdrawSemantics) withdrawLocalContainerSemantics(receiver, true);
    taintTokenGraph(receiver);
  }
  for (const value of arguments_) {
    if (withdrawSemantics) withdrawLocalContainerSemantics(value, true);
    taintTokenGraph(value);
  }
}

function bindTokenLoopPattern(
  name: ts.BindingName,
  graph: TokenGraph | undefined,
  scope: CollectorScope,
  readExpression: ts.Node | null = null,
  inventoryOnly = false
): void {
  if (ts.isIdentifier(name)) {
    scope.bindings.set(
      name.text,
      withTokenGraph(
        {
          ...emptyValue(),
          ...(inventoryOnly ? { unknownAlternative: true, compoundRowInventory: true } : {}),
        },
        graph ?? { kind: 'unknown' }
      )
    );
    return;
  }
  const consumed = new Set<string>();
  name.elements.forEach((element, index) => {
    if (!ts.isBindingElement(element)) return;
    const keys = ts.isArrayBindingPattern(name)
      ? [String(index)]
      : tokenPropertyKeys(element.propertyName ?? element.name, scope);
    let selected: TokenGraph;
    if (element.dotDotDotToken) {
      if (isTokenContainerGraph(graph)) {
        const entries = [...graph.members].filter(([key]) =>
          ts.isArrayBindingPattern(name) ? Number(key) >= index : !consumed.has(key)
        );
        selected = {
          ...graph,
          members: new Map(
            ts.isArrayBindingPattern(name)
              ? entries.map(([, value], i) => [String(i), value])
              : entries
          ),
        };
      } else selected = { kind: 'unknown' };
    } else selected = tokenMember(graph, keys, readExpression);
    selected = withTokenRowReads(selected, [
      ...tokenRowReadDependencies(graph),
      ...(element.propertyName && ts.isComputedPropertyName(element.propertyName)
        ? tokenRowReadDependencies(evaluateTokenGraph(element.propertyName.expression, scope))
        : []),
    ]);
    if (element.initializer)
      selected = tokenUnion([selected, evaluateTokenGraph(element.initializer, scope)]);
    for (const key of keys ?? []) consumed.add(key);
    bindTokenLoopPattern(element.name, selected, scope, readExpression, inventoryOnly);
  });
}
