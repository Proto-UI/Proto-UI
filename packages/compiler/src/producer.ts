/**
 * Direct TypeScript AST -> Structured HIR (IR_VERSION) producer.
 * Shares frontend analysis, authoring-symbol resolution, and capability metadata.
 */
import path from 'node:path';
import ts from 'typescript';
import { DIAGNOSTIC_CODES } from './diagnostic-catalog.ts';
import {
  analyzeProtoProgram,
  AUTHORING_DECLARATIONS,
  isCanonicalTsPath,
  locationOf,
  nodeLoc,
  unalias,
  unwrap,
  unwrapParent,
} from './frontend.ts';
import { getAuthoringLookup, targetSymbol } from './frontend/ast-utils.ts';
import { IR_VERSION, lookupDataType } from './ir.ts';
import type * as IR from './ir.ts';
import { SetupRun } from './setup-run.ts';
import { canonicalSpanFileName, findSpanSourceFile } from './sourcemap.ts';
import { ComponentIRDiagnostic, validateComponent } from './targets/validate.ts';
import { lowerBehavior, lowerBody, readOf } from './producer/behavior.ts';
import { lowerCap } from './producer/capabilities.ts';
import {
  CONTEXT_TYPES,
  FND,
  TRACKING,
  ProducerIssue,
  defaultComponentName,
  fail,
  literal,
  paramsOf,
  pick,
  readNumber,
  readString,
  reads,
  rejectSource,
  stringLiteralsOf,
  type BehaviorOptions,
  type BehaviorSource,
  type CapabilityEntry,
  type CapturedFn,
  type CompBuilder,
  type ComponentEntry,
  type ComponentProduction,
  type DeclarationSite,
  type HandleValue,
  type Made,
  type ProducerHost,
  type StaticEnv,
  type StaticObj,
  type StaticVal,
} from './producer/context.ts';
import { validateActionContexts } from './producer/action-context.ts';
import { defOf } from './producer/def-calls.ts';
import {
  authFn,
  bindCaptures,
  capturedFunction,
  dataOf,
  execSetup,
  fnOf,
  isData,
  lowerFn,
  makeAuthoringLib,
  optFn,
} from './producer/setup-runtime.ts';
import {
  absent,
  bindConstants,
  calleeOf,
  checkOptions,
  data,
  entries,
  evalStatic,
  keyOf,
  known,
  nil,
  obj,
  opt,
  opts,
  setupOptions,
  staticString,
} from './producer/static-eval.ts';
import {
  ctxKeyOf,
  exprType,
  externOf,
  familyOf,
  internNumberList,
  internPart,
  internNullable,
  internPresence,
  internRecord,
  internTagged,
  internTextList,
  lowerType,
  lowerTypeArg,
} from './producer/types-and-decls.ts';
import { lowerPrototypeView, validateAnatomyClaims } from './producer/view.ts';

export { AUTHORING_DECLARATIONS };
export type { ComponentEntry, DeclarationSite, ComponentProduction };

class ModuleProducer implements ProducerHost {
  readonly checker: ts.TypeChecker;
  readonly rootDir: string;
  readonly entryFile: ts.SourceFile;
  private readonly authoring: ReturnType<typeof getAuthoringLookup>;
  readonly types: IR.DataType[] = [];
  readonly typeKeys = new Map<string, IR.DataRef>();
  readonly keys: IR.ContextKeyIR[] = [];
  readonly declarations = new Map<string, DeclarationSite>();
  readonly externs: IR.ExternIR[] = [];
  readonly families: IR.AnatomyFamilyIR[] = [];
  readonly components: IR.ComponentBody[] = [];
  readonly lowered = new Map<Made, unknown>();
  /** Prototypes whose lowering has begun. One that is not in `lowered` yet is still open. */
  readonly begun = new Set<Made>();
  readonly usedCompIds = new Set<string>();
  readonly entryExports = new Map<ts.Symbol, string>();
  staticEnv: StaticEnv = new Map();
  readonly writes = new Map<ts.Symbol, boolean>();
  readonly handles = new WeakMap<object, HandleValue>();
  readonly made = new WeakMap<object, Made>();
  /** What each call made, when it ran once: the static evaluator reaches a call, not the value it made. */
  readonly sites = new Map<ts.Node, object | null>();
  readonly run: SetupRun;
  cur?: CompBuilder;
  setupDepth = 0;
  hookDepth = 0;
  globalSeq = 0;

  constructor(program: ts.Program, entryFile: ts.SourceFile, rootDir: string) {
    this.checker = program.getTypeChecker();
    this.entryFile = entryFile;
    this.rootDir = rootDir;
    this.authoring = getAuthoringLookup(program);
    this.run = new SetupRun(program);
    this.run.library = makeAuthoringLib(this);
  }

  entryValue(checkedExports: readonly ts.Symbol[], exportName: string): unknown {
    const exports = this.run.exportsOf(this.entryFile);
    const value = this.run.exportValue(exports, exportName);
    // Type-only aliases can precede live aliases of the same symbol. Keep checker order
    // among the initialized entry's own exports without evaluating sibling getters.
    for (const exp of checkedExports) {
      const name = exp.name;
      if (name === 'default' || !Object.hasOwn(exports, name)) continue;
      const target = unalias(this.checker, exp);
      if (target && !this.entryExports.has(target)) this.entryExports.set(target, name);
    }
    return value;
  }

  ownerName(call: ts.CallExpression): ts.Identifier | undefined {
    const cur = unwrapParent(call).parent;
    return cur && ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name) ? cur.name : undefined;
  }

  /** Remember a key or family that is the value of a module-level constant. */
  declare(id: string, call: ts.CallExpression): string {
    const name = this.ownerName(call);
    if (name && ts.isSourceFile(name.parent.parent.parent.parent))
      this.declarations.set(id, { fileName: call.getSourceFile().fileName, name: name.text });
    return id;
  }

  exportNameOf(call: ts.CallExpression): string | undefined {
    const id = this.ownerName(call),
      sym = id && this.symOf(id);
    return sym ? this.entryExports.get(sym) : undefined;
  }

  spanOf(node: ts.Node): IR.SourceSpan {
    return {
      file: canonicalSpanFileName(node.getSourceFile().fileName, this.rootDir),
      start: node.getStart(),
      end: node.getEnd(),
    };
  }

  symOf(node: ts.Node) {
    return targetSymbol(this.checker, node);
  }

  typeOf(node: ts.Node) {
    return this.checker.getTypeAtLocation(node);
  }

  authName(expr: ts.Expression) {
    return this.authoring.nameOf(expr);
  }

  /** Type aliases preserve the resolved authoring declaration; a matching user spelling does not. */
  authContext(type: ts.Type): boolean {
    const symbol = unalias(this.checker, type.getSymbol());
    const name = symbol && this.authoring.get(symbol);
    return name !== undefined && CONTEXT_TYPES.has(name);
  }

  /** A registered authoring callback receives its first actual argument from the host phase. */
  callbackContext(fn: ts.FunctionLikeDeclaration): ReadonlySet<ts.Symbol> {
    const param = paramsOf(fn).at(0);
    const symbol = param && ts.isIdentifier(param.name) ? this.symOf(param.name) : undefined;
    return new Set(symbol ? [symbol] : []);
  }

  declName(v: unknown, at: ts.Node, what: string): string {
    return typeof v === 'string' && v
      ? v
      : rejectSource(
          DIAGNOSTIC_CODES.staticName,
          'name',
          at,
          `${what} name must be a non-empty string.`
        );
  }

  known(expr: ts.Expression, what: string): unknown {
    return known(this, expr, what);
  }
  data(v: StaticVal | undefined, what: string): unknown {
    return data(this, v, what);
  }
  opts(arg: ts.Expression | undefined, env: StaticEnv): StaticObj | undefined {
    return opts(this, arg, env);
  }
  obj(v: StaticVal | undefined, at?: ts.Node): StaticObj | undefined {
    return obj(this, v, at);
  }
  opt(o: StaticObj | undefined, key: string): StaticVal | undefined {
    return opt(o, key);
  }
  entries(o: StaticObj | undefined): [string, StaticVal][] {
    return entries(o);
  }
  checkOptions(o: StaticObj | undefined, keys: readonly string[], what: string): void {
    checkOptions(o, keys, what);
  }
  setupOptions(
    o: unknown,
    keys: readonly string[],
    at: ts.Node,
    what: string,
    optional = true
  ): [string, unknown][] {
    return setupOptions(this, o, keys, at, what, optional);
  }
  calleeOf(call: ts.CallExpression): Extract<StaticVal, { kind: 'fn' }> | undefined {
    return calleeOf(this, call);
  }
  absent(v: StaticVal | undefined): boolean {
    return absent(this, v);
  }
  nil(n?: ts.Node): boolean {
    return nil(this, n);
  }
  staticString(expr?: ts.Expression, env = this.staticEnv): string | undefined {
    return staticString(this, expr, env);
  }
  keyOf(name: ts.PropertyName, env = this.staticEnv, depth = 0): string | undefined {
    return keyOf(this, name, env, depth);
  }
  evalStatic(
    expr: ts.Expression,
    env: StaticEnv,
    depth = 0,
    active = new Set<ts.FunctionLikeDeclaration>(),
    selectedCallee?: Extract<StaticVal, { kind: 'fn' }>
  ): StaticVal | undefined {
    return evalStatic(this, expr, env, depth, active, selectedCallee);
  }
  bindConstants(
    st: ts.VariableStatement,
    env: StaticEnv,
    evaluate: (e: ts.Expression) => StaticVal
  ): void {
    bindConstants(this, st, env, evaluate);
  }

  internRecord(fields: readonly IR.DataField[], source: IR.SourceSpan): IR.DataRef {
    return internRecord(this, fields, source);
  }
  internTagged(
    discriminant: string,
    cases: readonly IR.TaggedCase[],
    source: IR.SourceSpan
  ): IR.DataRef {
    return internTagged(this, discriminant, cases, source);
  }
  internPart(kind: 'part' | 'parts', family: string, role: string, at: ts.Node): IR.DataRef {
    return internPart(this, kind, family, role, at);
  }
  internNullable(value: IR.ValueType, source: IR.SourceSpan): IR.DataRef {
    return internNullable(this, value, source);
  }
  internPresence(value: IR.ValueType, source: IR.SourceSpan): IR.DataRef {
    return internPresence(this, value, source);
  }
  internTextList(source: IR.SourceSpan): IR.DataRef {
    return internTextList(this, source);
  }
  internNumberList(source: IR.SourceSpan): IR.DataRef {
    return internNumberList(this, source);
  }
  lowerType(type: ts.Type, node: ts.Node, widen = false, active?: Set<ts.Type>): IR.ValueType {
    return lowerType(this, type, node, widen, active);
  }
  lowerTypeArg(call: ts.CallExpression, index: number, fallback: () => IR.ValueType): IR.ValueType {
    return lowerTypeArg(this, call, index, fallback);
  }
  exprType(expr: ts.Expression, expected?: IR.ValueType): IR.ValueType {
    return exprType(this, expr, expected);
  }

  madeOf<K extends Made['kind']>(
    v: unknown,
    kinds: readonly K[],
    at: ts.Node,
    code: string,
    msg: string
  ): Extract<Made, { kind: K }> {
    const m = this.made.get(v as object);
    return m && (kinds as readonly string[]).includes(m.kind)
      ? (m as Extract<Made, { kind: K }>)
      : fail(code, at, msg);
  }

  once<T>(m: Made, list: T[], f: () => T): T {
    if (!this.lowered.has(m)) {
      const x = f();
      list.push(x);
      this.lowered.set(m, x);
    }
    return this.lowered.get(m) as T;
  }

  ctxKeyOf(v: unknown, at: ts.Node): IR.ContextKeyIR {
    return ctxKeyOf(this, v, at);
  }
  externOf(v: unknown, at: ts.Node): IR.ExternIR {
    return externOf(this, v, at);
  }
  familyOf(v: unknown, at: ts.Node): IR.AnatomyFamilyIR {
    return familyOf(this, v, at);
  }

  refOf(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined {
    const inner = unwrap(expr);
    if (ts.isIdentifier(inner)) {
      const sym = this.symOf(inner);
      return sym && (bound?.get(sym) ?? comp.env.get(sym));
    }
    const key = ts.isPropertyAccessExpression(inner)
      ? inner.name.text
      : ts.isElementAccessExpression(inner)
        ? (readString(inner.argumentExpression) ?? readNumber(inner.argumentExpression)?.toString())
        : undefined;
    const base =
      key === undefined
        ? undefined
        : this.refOf(comp, (inner as ts.PropertyAccessExpression).expression, bound);
    return base?.kind === 'value' &&
      base.value !== null &&
      (typeof base.value === 'object' || typeof base.value === 'function')
      ? this.asHandle((base.value as Record<string, unknown>)[key!])
      : undefined;
  }

  lookupHandle(
    comp: CompBuilder,
    expr: ts.Expression,
    bound?: Map<ts.Symbol, HandleValue>
  ): HandleValue | undefined {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? undefined : h;
  }

  valueAt(comp: CompBuilder, expr: ts.Expression, bound?: Map<ts.Symbol, HandleValue>): unknown {
    const h = this.refOf(comp, expr, bound);
    return h?.kind === 'value' ? h.value : undefined;
  }

  litOf(v: unknown, expected?: IR.ValueType): { expr: IR.Expr; type: IR.ValueType } | undefined {
    const value = literal(v);
    return (
      value && {
        expr: { kind: 'lit', value },
        type:
          value.kind === 'numbers'
            ? this.internNumberList(this.spanOf(this.entryFile))
            : value.kind !== 'text'
              ? value.kind
              : expected && lookupDataType(this.types, expected)?.kind === 'text-literal'
                ? expected
                : 'text',
      }
    );
  }

  withEnv<T>(env: StaticEnv | undefined, f: () => T): T {
    const saved = this.staticEnv;
    if (env) this.staticEnv = env;
    try {
      return f();
    } finally {
      this.staticEnv = saved;
    }
  }

  lowerBehavior(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    fn: ts.FunctionLikeDeclaration,
    retType: IR.ValueType,
    opts: BehaviorOptions = {}
  ): IR.Behavior {
    return lowerBehavior(this, comp, id, name, phase, fn, retType, opts);
  }

  lowerBody(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    source: BehaviorSource,
    retType: IR.ValueType,
    opts: BehaviorOptions = {}
  ): IR.Behavior {
    return lowerBody(this, comp, id, name, phase, source, retType, opts);
  }

  readOf(
    comp: CompBuilder,
    name: string,
    h: HandleValue,
    expected: IR.ValueType,
    at: ts.Node
  ): string {
    return readOf(this, comp, name, h, expected, at);
  }

  lowerCap<K extends IR.CapabilityKind>(
    comp: CompBuilder,
    kind: K,
    callNode: ts.Node,
    o?: unknown,
    meta?: IR.CapabilityUse<K>['meta'],
    more?: readonly CapabilityEntry[]
  ): IR.CapabilityUse<K> {
    return lowerCap(this, comp, kind, callNode, o, meta, more);
  }

  /** The values a text handle is known to have, empty when they are open. Not a text handle: none. */
  textValues(h: HandleValue): readonly string[] | undefined {
    if (!reads(h)) return undefined;
    const data = lookupDataType(this.types, h.type);
    if (data?.kind === 'text-literal') return [data.value];
    return h.type === 'text' ? (h.literals ?? []) : undefined;
  }

  valuesIn(h: HandleValue, allowed: readonly string[]): boolean {
    const values = this.textValues(h);
    return !!values?.length && values.every((value) => allowed.includes(value));
  }

  /** The text values the first type argument of `call` allows, or else those `fn` returns. */
  literalsOf(call: ts.CallExpression, fn?: ts.SignatureDeclaration) {
    const arg = call.typeArguments?.[0];
    const literals = stringLiteralsOf(
      arg
        ? this.checker.getTypeFromTypeNode(arg)
        : fn && this.checker.getSignatureFromDeclaration(fn)?.getReturnType()
    );
    return literals ? { literals } : {};
  }

  asHandle(v: unknown): HandleValue {
    return this.handles.get(v as object) ?? { kind: 'value', value: v };
  }

  handle<T extends object>(h: HandleValue, obj: T = this.run.obj() as T): T {
    this.handles.set(obj, h);
    return obj;
  }

  make(m: Made): object {
    const o = this.run.obj();
    this.made.set(o, m);
    if ('site' in m) this.sites.set(m.site, this.sites.has(m.site) ? null : o);
    return o;
  }

  at(o: unknown, key: string, fallback: ts.Node): ts.Node {
    return (
      this.run.objNode(o)?.properties.findLast((p) => p.name && this.keyOf(p.name) === key) ??
      fallback
    );
  }

  dataOf(v: unknown, what: string, at: ts.Node): unknown {
    return dataOf(this, v, what, at);
  }
  isData(v: object): boolean {
    return isData(this, v);
  }
  returnType(decl: ts.FunctionLikeDeclaration): IR.ValueType {
    return this.lowerType(this.typeOf(decl).getCallSignatures()[0]!.getReturnType(), decl, true);
  }
  fnOf(v: unknown, at: ts.Node, code: string, msg: string): CapturedFn | undefined {
    return fnOf(this, v, at, code, msg);
  }
  optFn(o: unknown, k: string, site: ts.Node): CapturedFn | undefined {
    return optFn(this, o, k, site);
  }
  lowerFn(
    comp: CompBuilder,
    id: string,
    name: string,
    phase: IR.Behavior['phase'],
    f: CapturedFn,
    rt: IR.ValueType,
    o: { argTypes?: IR.ValueType[] } = {}
  ): void {
    lowerFn(this, comp, id, name, phase, f, rt, o);
  }
  bindCaptures(fn: unknown, at: ts.Node, bound: Map<ts.Symbol, HandleValue>): void {
    bindCaptures(this, fn, at, bound);
  }
  exec<T>(at: ts.Node, f: () => T): T {
    return execSetup(this, at, f);
  }
  authFn(
    label: string,
    impl: (site: ts.CallExpression, ...a: unknown[]) => unknown
  ): (...a: unknown[]) => unknown {
    return authFn(this, label, impl);
  }

  compilePrototype(p: Extract<Made, { kind: 'proto' }>, publicName?: string): IR.ComponentBody {
    this.begun.add(p);
    const call = p.site,
      setup = pick(p.decl, 'setup');
    this.declName(pick(p.decl, 'name'), this.at(p.decl, 'name', call), 'Prototype');
    if (typeof setup !== 'function')
      fail(
        'producer/setup',
        this.at(p.decl, 'setup', call),
        'Setup is not a function the compiler can read.'
      );
    const name =
      publicName ??
      this.exportNameOf(call) ??
      this.ownerName(call)?.text ??
      defaultComponentName(call.getSourceFile().fileName);
    let compId = name;
    while (this.usedCompIds.has(compId)) compId = `${name}_${++this.globalSeq}`;
    this.usedCompIds.add(compId);
    const comp: CompBuilder = {
      compId,
      seq: 0,
      nextId: (prefix) => `${prefix}:${++comp.seq}`,
      props: [],
      consumes: [],
      provides: [],
      fields: [],
      domains: [],
      signals: [],
      controlled: [],
      capabilities: [],
      behaviors: [],
      tasks: [],
      created: [],
      mounted: [],
      updated: [],
      unmounted: [],
      beforeDispose: [],
      observers: [],
      connections: [],
      projections: [],
      actions: [],
      exposed: new Set(),
      env: new Map(),
      helperCache: new WeakMap(),
      specialized: new WeakMap(),
    };
    const prev = this.cur,
      savedStatic = this.staticEnv,
      def = (comp.def = defOf(this, comp));
    this.staticEnv = capturedFunction(this, setup, call)?.env ?? new Map();
    this.cur = comp;
    this.setupDepth++;
    let render: unknown;
    try {
      render = this.exec(call, () => this.run.call(setup, def));
    } catch (error) {
      this.staticEnv = savedStatic;
      throw error;
    } finally {
      this.setupDepth--;
      this.cur = prev;
    }
    try {
      const renderer = capturedFunction(this, render, call, comp.env);
      if (!renderer?.decl.body) fail('producer/view', call, 'setup must return renderer.');
      const merged = new Map(this.staticEnv);
      for (const [symbol, value] of renderer.env) merged.set(symbol, value);
      this.staticEnv = merged;
      validateActionContexts(comp);
      validateAnatomyClaims(this, comp, call);
      const rootView = lowerPrototypeView(this, comp, renderer.decl);
      return {
        id: comp.compId,
        name,
        source: this.spanOf(call),
        props: comp.props,
        consumes: comp.consumes,
        provides: comp.provides,
        fields: comp.fields,
        ...(comp.domains.length ? { domains: comp.domains } : {}),
        signals: comp.signals,
        ...(comp.controlled.length ? { controlled: comp.controlled } : {}),
        capabilities: comp.capabilities,
        ...(comp.callbackLists && {
          callbackLists: Array.from(comp.callbackLists.values(), (entry) => entry.source),
        }),
        behaviors: comp.behaviors,
        tasks: comp.tasks,
        created: comp.created,
        ...(comp.mounted.length ? { mounted: comp.mounted } : {}),
        ...(comp.updated.length ? { updated: comp.updated } : {}),
        ...(comp.unmounted.length ? { unmounted: comp.unmounted } : {}),
        ...(comp.beforeDispose.length ? { beforeDispose: comp.beforeDispose } : {}),
        ...(comp.observers.length ? { observers: comp.observers } : {}),
        ...(comp.connections.length ? { connections: comp.connections } : {}),
        projections: comp.projections,
        actions: comp.actions,
        view: rootView,
      };
    } finally {
      this.staticEnv = savedStatic;
    }
  }
}

export function produceComponentIR(
  program: ts.Program,
  entry: ComponentEntry
): ComponentProduction {
  const analysis = analyzeProtoProgram(program),
    { sourceClosure } = analysis;
  const sourceErrors = analysis.diagnostics.filter((diag) => diag.category === 'source-invalid');
  if (sourceErrors.length > 0)
    return { status: 'unavailable', diagnostics: sourceErrors, sourceClosure };
  if (!sourceClosure.complete)
    return {
      status: 'unavailable',
      diagnostics: analysis.diagnostics.filter((diag) => diag.category !== 'source-invalid'),
      sourceClosure,
    };

  const cwd = (sourceClosure.configuration.currentDirectory as string) ?? process.cwd();
  const filePath = path.resolve(cwd, entry.fileName),
    entryFile = program.getSourceFile(filePath);
  if (!entryFile) {
    return {
      status: 'unavailable',
      sourceClosure,
      diagnostics: [
        {
          code: DIAGNOSTIC_CODES.missingEntry,
          ruleId: 'proto/entry',
          criterion: [`${FND}LANGUAGE`],
          category: 'compiler-missing',
          severity: 'info',
          message: `Missing entry ${entry.fileName}.`,
          capabilityKey: 'producer/entry',
          trackingRef: TRACKING,
        },
      ],
    };
  }

  try {
    const prod = new ModuleProducer(program, entryFile, cwd);
    const exportName = entry.exportName ?? 'default';
    const moduleSymbol = prod.checker.getSymbolAtLocation(entryFile);
    const checkedExports = moduleSymbol ? prod.checker.getExportsOfModule(moduleSymbol) : [];
    const selected = checkedExports.find((exp) => exp.name === exportName);
    const exportDecl = unalias(prod.checker, selected)?.valueDeclaration;
    const targetExpr =
      exportDecl && ts.isExportAssignment(exportDecl) && !exportDecl.isExportEquals
        ? exportDecl.expression
        : exportDecl && ts.isVariableDeclaration(exportDecl)
          ? exportDecl.initializer
          : undefined;
    const callee =
      targetExpr && ts.isCallExpression(unwrap(targetExpr))
        ? prod.symOf((unwrap(targetExpr) as ts.CallExpression).expression)
        : undefined;
    if (
      callee?.name === 'definePrototype' &&
      !isCanonicalTsPath(
        callee.declarations?.[0]?.getSourceFile().fileName ?? '',
        AUTHORING_DECLARATIONS
      )
    )
      fail(
        'producer/authoring-origin',
        exportDecl!,
        'definePrototype must resolve to @proto.ui/core/authoring.'
      );
    // The declaration identifies the selected binding. The entry owns initialization,
    // including sibling re-exports and cycles through forwarding modules.
    const pm = prod.madeOf(
      prod.exec(entryFile, () => prod.entryValue(checkedExports, exportName)),
      ['proto'],
      exportDecl ?? entryFile,
      'producer/entry',
      `Export ${exportName} is not a Prototype.`
    );
    const rootName =
      entry.publicName ?? (exportName === 'default' ? defaultComponentName(filePath) : exportName);
    const component: IR.ComponentIR = {
      version: IR_VERSION,
      ...prod.compilePrototype(pm, rootName),
      ...(prod.families.length ? { families: prod.families } : {}),
      types: prod.types,
      keys: prod.keys,
      externs: prod.externs,
      components: prod.components,
    };
    try {
      validateComponent(component);
    } catch (error) {
      const diagnostic =
        error instanceof ComponentIRDiagnostic
          ? error
          : new ComponentIRDiagnostic(
              'compiler-missing',
              undefined,
              `IR validation failed: ${error instanceof Error ? error.message : String(error)}`,
              [],
              'compiler-missing'
            );
      // Validation describes our lowering. A malformed IR does not establish
      // that the original TypeScript violated the authoring contract.
      const category =
        diagnostic.category === 'invalid-ir' ? 'compiler-missing' : diagnostic.category;
      const span = diagnostic.source;
      // External modules can share the same shortened name. Never attribute
      // their offsets to an arbitrary file with that basename.
      const sourceFile = findSpanSourceFile(program, cwd, span?.file);
      const located =
        span && sourceFile ? locationOf(sourceFile, span.start, span.end - span.start) : undefined;
      // A resolved location replaces the class's offset prefix. An unresolved
      // or ambiguous span stays in the message rather than being misattributed.
      const prefix = span ? `${span.file}:${span.start}-${span.end}: ` : '';
      const location = located ?? (span ? undefined : nodeLoc(exportDecl ?? entryFile));
      return {
        status: 'unavailable',
        sourceClosure,
        diagnostics: [
          {
            code: diagnostic.code,
            ruleId: 'proto/checked-ir',
            criterion: [`${FND}IR`, `${FND}DIAGNOSTICS`],
            category,
            severity: category === 'source-invalid' ? 'error' : 'info',
            message:
              located && diagnostic.message.startsWith(prefix)
                ? diagnostic.message.slice(prefix.length)
                : diagnostic.message,
            ...(location ? { location } : {}),
            callChain: [...diagnostic.bindings],
            capabilityKey: `producer/checked-ir/${diagnostic.code}`,
            trackingRef: TRACKING,
          },
        ],
      };
    }
    return {
      status: 'produced',
      sourceClosure,
      component,
      declarations: prod.declarations,
      diagnostics: [],
    };
  } catch (error) {
    if (error instanceof ProducerIssue) {
      return {
        status: 'unavailable',
        sourceClosure,
        ...(error.transient ? { transient: true as const } : {}),
        diagnostics: [
          {
            code: error.code,
            ruleId: error.capabilityKey ? `proto/${error.capabilityKey}` : 'proto/producer',
            criterion: [`${FND}LANGUAGE`, `${FND}VALUES`],
            category: error.category,
            severity: error.category === 'source-invalid' ? 'error' : 'info',
            message: error.message,
            location: nodeLoc(error.node),
            ...(error.capabilityKey
              ? { capabilityKey: error.capabilityKey, trackingRef: TRACKING }
              : {}),
          },
        ],
      };
    }
    throw error;
  }
}
