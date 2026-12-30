/**
 * Top-level Proto 0.4 program analysis driver: runs the 7 Proto lint rules,
 * maps TypeScript and closure diagnostics, and caches immutable analysis snapshots.
 */
import ts from 'typescript';
import {
  DIAGNOSTIC_CODES,
  DIAGNOSTIC_RULES,
  typescriptDiagnosticCode,
} from '../diagnostic-catalog.ts';
import {
  accessAt,
  callbackBinding,
  enclosingFunction,
  isAuthHandle,
  locationOf,
  nodeAt,
  nodeLoc,
  sourceBinding,
  unalias,
} from './ast-utils.ts';
import {
  collectSetupFunctions,
  createCaptureLookup,
  mutatedMember,
  persistentCaptureMessage,
} from './captures.ts';
import {
  getProtoSourceClosure,
  planSourceChecks,
  semanticDiagnostics,
  type SourceChecks,
} from './closure.ts';
import { programRecords } from './program.ts';
import {
  checkPureCallable,
  COMPARE_OPS,
  DEFINITE_TS_ERRORS,
  EQUALITY_OPS,
  isCompositeOperand,
  isOnly,
  isStringType,
  isUnknown,
  NUMERIC_OPS,
  typeDomains,
} from './purity.ts';
import {
  AUTHORING_DECLARATIONS,
  canonicalJson,
  COMPILER_VERSION,
  fnd,
  isCanonicalTsPath,
  isTrustedRuntimeImplementationSource,
  LANGUAGE_VERSION,
  PRELUDE_PATH,
  PROTO_TARGETS,
  RULE_SET_VERSION,
  sha256,
  type ProtoAnalysis,
  type ProtoAnalysisOptions,
  type ProtoDiagnostic,
  type ProtoTarget,
  type ProtoTargetAnalysis,
} from './types.ts';

const SK = ts.SyntaxKind;

const analysisCache = new WeakMap<ts.Program, ProtoAnalysis>();

// The producer and each target share the same diagnostics and closure. Freeze the
// plain snapshot built below, leaving the checker, syntax trees and host untouched.
function freezeAnalysisData(value: unknown): void {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return;
  if (Array.isArray(value)) {
    Object.freeze(value);
    for (const item of value) freezeAnalysisData(item);
    return;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return;
  const record = Object.freeze(value as Record<string, unknown>);
  for (const key in record) if (Object.hasOwn(record, key)) freezeAnalysisData(record[key]);
}

export function analyzeProtoProgram(
  program: ts.Program,
  input: ProtoAnalysisOptions = {}
): ProtoAnalysis {
  const { target } = input;
  if (target !== undefined && !PROTO_TARGETS.includes(target))
    throw new TypeError(`Unknown target: ${target}`);
  let base = analysisCache.get(program);
  if (!base) {
    const closure = getProtoSourceClosure(program),
      checker = program.getTypeChecker();
    const diagnostics: ProtoDiagnostic[] = [];
    const reporter = createAnalysisReporter(checker, diagnostics);
    const domains = createDomainHelpers(checker, reporter);
    const checks = planSourceChecks(program, closure);
    const handledAccess = lintAuthoringSources(program, checker, reporter, domains, checks);
    collectTypescriptDiagnostics(program, checker, reporter, handledAccess, checks);
    collectSourceClosureDiagnostics(program, closure, diagnostics);
    base = summarizeAnalysis(closure, diagnostics);
    freezeAnalysisData(base);
    analysisCache.set(program, base);
  }
  if (target === undefined) return base;
  return Object.freeze({
    ...base,
    analysisConfigurationHash: sha256(
      canonicalJson({ ...base.sourceClosure.configuration, selectedTarget: target })
    ),
    selectedTarget: target,
  });
}

type AnalysisReporter = ReturnType<typeof createAnalysisReporter>;
type DomainHelpers = ReturnType<typeof createDomainHelpers>;

function createAnalysisReporter(checker: ts.TypeChecker, diagnostics: ProtoDiagnostic[]) {
  const contextOf = (node?: ts.Node): Pick<ProtoDiagnostic, 'relatedLocations' | 'callChain'> => {
    if (!node) return {};
    const subj = ts.isCallExpression(node) ? node.expression : node;
    const sym = unalias(
      checker,
      checker.getSymbolAtLocation(subj) ??
        (ts.isPropertyAccessExpression(subj) ? checker.getSymbolAtLocation(subj.name) : undefined)
    );
    return sym
      ? {
          relatedLocations: (sym.declarations ?? [])
            .filter((d) => !isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH))
            .map(nodeLoc),
          callChain: [sym.getName()],
        }
      : {};
  };
  const reportInvalid = (
    ruleKey: keyof typeof DIAGNOSTIC_RULES,
    message: string | (() => string),
    node: ts.Node,
    extra?: { callChain?: readonly string[]; relatedNodes?: readonly ts.Node[] }
  ) => {
    if (isTrustedRuntimeImplementationSource(node.getSourceFile())) return;
    const [code, ruleId, criteria] = DIAGNOSTIC_RULES[ruleKey];
    const ctx = contextOf(node);
    const rawRelated = extra?.relatedNodes?.length
      ? [
          ...extra.relatedNodes
            .filter((n) => !isCanonicalTsPath(n.getSourceFile().fileName, PRELUDE_PATH))
            .map(nodeLoc),
          ...(ctx.relatedLocations ?? []),
        ]
      : ctx.relatedLocations;
    const related =
      rawRelated === undefined
        ? undefined
        : [...new Map(rawRelated.map((loc) => [JSON.stringify(loc), loc])).values()];
    const callChain = extra?.callChain?.length ? [...extra.callChain] : ctx.callChain;
    diagnostics.push({
      code,
      ruleId,
      criterion: criteria.map(fnd),
      category: 'source-invalid',
      severity: 'error',
      message: typeof message === 'string' ? message : message(),
      location: nodeLoc(node),
      ...(related !== undefined ? { relatedLocations: related } : {}),
      ...(callChain !== undefined ? { callChain } : {}),
    });
  };
  const reportMissing = (
    capabilityKey: string,
    message: string,
    node?: ts.Node,
    ruleId = 'proto/complete-analysis',
    criterion = [fnd('COMPLETE')]
  ) => {
    if (node && isTrustedRuntimeImplementationSource(node.getSourceFile())) return;
    diagnostics.push({
      code: DIAGNOSTIC_CODES.compilerMissing,
      ruleId,
      criterion,
      category: 'compiler-missing',
      severity: 'info',
      message,
      ...(node ? { location: nodeLoc(node), ...contextOf(node) } : {}),
      capabilityKey,
      trackingRef: null,
    });
  };
  return { diagnostics, contextOf, reportInvalid, reportMissing };
}

function createDomainHelpers(checker: ts.TypeChecker, reporter: AnalysisReporter) {
  const { reportInvalid, reportMissing } = reporter;
  const typeAt = (node: ts.Node) => checker.getTypeAtLocation(node);
  const typeText = (node: ts.Node) => checker.typeToString(typeAt(node));
  const domsOf = (node: ts.Node) => typeDomains(typeAt(node), checker);
  const requireScalar = (expr: ts.Expression, expected: 'boolean' | 'number', op?: string) => {
    const doms = domsOf(expr);
    if (isUnknown(doms) || (expected === 'number' && doms.size > 1)) {
      if (!isOnly(doms, 'never'))
        reportMissing(
          expected === 'boolean' ? 'frontend/condition-domain' : 'frontend/numeric-operand-domain',
          `${op ?? 'Condition'} domain unresolved.`,
          expr,
          expected === 'boolean' ? 'proto/explicit-bool-condition' : 'proto/no-implicit-coercion',
          [fnd('VALUES')]
        );
    } else if (!isOnly(doms, expected)) {
      reportInvalid(
        expected === 'boolean' ? 'bool' : 'coer',
        expected === 'boolean'
          ? `Condition needs boolean (got ${typeText(expr)}); write an explicit predicate.`
          : `Numeric ${op} needs number, got ${typeText(expr)}.`,
        expr
      );
    }
  };
  return { typeAt, typeText, domsOf, requireScalar };
}

interface AuthoringLintEnv {
  checker: ts.TypeChecker;
  setups: ReturnType<typeof collectSetupFunctions>;
  findPersistentCapture: ReturnType<typeof createCaptureLookup>;
  reportInvalid: AnalysisReporter['reportInvalid'];
  reportMissing: AnalysisReporter['reportMissing'];
  typeAt: DomainHelpers['typeAt'];
  typeText: DomainHelpers['typeText'];
  domsOf: DomainHelpers['domsOf'];
  requireScalar: DomainHelpers['requireScalar'];
  handledAccess: Set<ts.Node>;
}

function checkAuthoringCallbacks(node: ts.Node, env: AuthoringLintEnv): void {
  const { checker, reportInvalid, typeAt } = env;
  if (ts.isCallExpression(node) && node.arguments.length >= 2) {
    const decl = callbackBinding(checker, node.expression);
    if (
      decl &&
      isCanonicalTsPath(decl.getSourceFile().fileName, AUTHORING_DECLARATIONS) &&
      ts.isMethodSignature(decl) &&
      ts.isInterfaceDeclaration(decl.parent)
    ) {
      const iface = decl.parent.name.text,
        method = decl.name.getText();
      if (iface === 'EventDefinition' && node.arguments.length === 3) {
        const response = node.arguments[2]!;
        if (typeAt(response).getProperty('preventDefault'))
          checkPureCallable(
            checker,
            sourceBinding(checker, response, 'preventDefault'),
            response,
            true,
            (site, msg, chain, sites) =>
              reportInvalid('resp', msg, site, { callChain: chain, relatedNodes: sites })
          );
      } else if (
        ((iface === 'Definition' && method === 'derive') ||
          (iface === 'ContextDefinition' && method === 'provide')) &&
        node.arguments[1]
      ) {
        const callback = node.arguments[1];
        checkPureCallable(
          checker,
          sourceBinding(checker, callback),
          callback,
          false,
          (site, msg, chain, sites) =>
            reportInvalid('pure', msg, site, { callChain: chain, relatedNodes: sites })
        );
      }
    }
  }
}

function checkCapturesAndScalarDomains(node: ts.Node, env: AuthoringLintEnv): void {
  const { checker, setups, reportInvalid, typeAt, typeText, requireScalar } = env;
  if (
    (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
    isAuthHandle(typeAt(node), checker) &&
    !checker.isTypeAssignableTo(typeAt(node.expression), typeAt(node))
  ) {
    reportInvalid('cap', `Cannot assert to capability ${typeText(node)}.`, node);
  }
  if (mutatedMember(node)) reportInvalid('mut', 'Composite values are immutable.', node);
  if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Let) {
    const owner = enclosingFunction(node),
      scope = owner === undefined ? node.getSourceFile() : setups.has(owner) ? owner : undefined;
    const capture = scope && env.findPersistentCapture(node, scope);
    if (capture)
      reportInvalid('pc', () => persistentCaptureMessage(checker, capture), capture.write);
  }
  if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node))
    requireScalar(node.expression, 'boolean');
  else if (ts.isForStatement(node) && node.condition) requireScalar(node.condition, 'boolean');
  else if (ts.isConditionalExpression(node)) requireScalar(node.condition, 'boolean');
  else if (ts.isPrefixUnaryExpression(node)) {
    if (node.operator === SK.ExclamationToken) requireScalar(node.operand, 'boolean');
    else if (
      [SK.PlusToken, SK.MinusToken, SK.TildeToken, SK.PlusPlusToken, SK.MinusMinusToken].includes(
        node.operator
      )
    )
      requireScalar(node.operand, 'number', ts.tokenToString(node.operator) ?? 'op');
  } else if (ts.isPostfixUnaryExpression(node))
    requireScalar(node.operand, 'number', ts.tokenToString(node.operator) ?? 'op');
}

function checkBinaryOperatorDomains(node: ts.BinaryExpression, env: AuthoringLintEnv): void {
  const { checker, reportInvalid, reportMissing, typeAt, domsOf, requireScalar } = env;
  const op = node.operatorToken.kind;
  if (op === SK.AmpersandAmpersandToken || op === SK.BarBarToken) {
    requireScalar(node.left, 'boolean');
    if (!isOnly(domsOf(node.right), 'boolean'))
      reportMissing(
        'frontend/short-circuit-value-semantics',
        'Short-circuit value unresolved.',
        node
      );
    return;
  }
  if (NUMERIC_OPS.has(op)) {
    const label = ts.tokenToString(op) ?? 'op';
    requireScalar(node.left, 'number', label);
    requireScalar(node.right, 'number', label);
    return;
  }
  const addition = op === SK.PlusToken || op === SK.PlusEqualsToken,
    comparison = COMPARE_OPS.has(op);
  if (!addition && !comparison && !EQUALITY_OPS.has(op)) return;
  const left = typeAt(node.left),
    right = typeAt(node.right),
    leftDom = typeDomains(left, checker),
    rightDom = typeDomains(right, checker),
    vague = isUnknown(leftDom) || isUnknown(rightDom) || leftDom.size > 1 || rightDom.size > 1;
  if (addition) {
    if (vague)
      reportMissing(
        'frontend/addition-domains',
        'Addition domains unresolved.',
        node,
        'proto/no-implicit-coercion',
        [fnd('VALUES')]
      );
    else if (
      !(
        (isOnly(leftDom, 'number') && isOnly(rightDom, 'number')) ||
        (isOnly(leftDom, 'string') && isOnly(rightDom, 'string'))
      )
    )
      reportInvalid(
        'coer',
        `Cannot convert ${checker.typeToString(left)} and ${checker.typeToString(right)}.`,
        node
      );
  } else if (comparison) {
    if (vague)
      reportMissing(
        'frontend/comparison-domains',
        'Comparison domains unresolved.',
        node,
        'proto/no-implicit-coercion',
        [fnd('VALUES')]
      );
    else if (isOnly(leftDom, 'string') && isOnly(rightDom, 'string'))
      reportMissing('frontend/text-ordering', 'Text ordering unadmitted.', node, 'proto/text-api', [
        fnd('TEXT'),
      ]);
    else if (!(isOnly(leftDom, 'number') && isOnly(rightDom, 'number')))
      reportInvalid(
        'coer',
        `Cannot compare ${checker.typeToString(left)} and ${checker.typeToString(right)}.`,
        node
      );
  } else {
    if (isCompositeOperand(left, checker) && isCompositeOperand(right, checker))
      reportInvalid('eq', 'Use equals(left, right) for composite values.', node);
    else if (
      !(
        leftDom.size === 1 &&
        rightDom.size === 1 &&
        [...leftDom][0] === [...rightDom][0] &&
        !isUnknown(leftDom) &&
        !leftDom.has('object')
      )
    ) {
      if (
        (op === SK.EqualsEqualsToken || op === SK.ExclamationEqualsToken) &&
        !isUnknown(leftDom) &&
        !isUnknown(rightDom) &&
        !leftDom.has('object') &&
        !rightDom.has('object')
      )
        reportInvalid('coer', `${ts.tokenToString(op)} requires one common scalar type.`, node);
      else
        reportMissing(
          'frontend/equality-domain-compatibility',
          'Equality domains unresolved.',
          node,
          'proto/no-implicit-coercion',
          [fnd('VALUES'), fnd('EQUALITY')]
        );
    }
  }
}

function checkStringAndUnicodeLint(node: ts.Node, env: AuthoringLintEnv): void {
  const { checker, reportInvalid, typeAt, domsOf, handledAccess } = env;
  if (ts.isPropertyAccessExpression(node)) {
    const member = node.name.text;
    if (
      (member === 'length' || member === 'charAt') &&
      isStringType(typeAt(node.expression), checker)
    ) {
      handledAccess.add(node);
      reportInvalid('text', `String ${member} uses UTF-16 code units.`, node);
    }
  } else if (ts.isElementAccessExpression(node)) {
    const arg = node.argumentExpression;
    const member = ts.isStringLiteralLike(arg) ? arg.text : undefined;
    if (
      (member === 'length' ||
        member === 'charAt' ||
        isOnly(domsOf(arg), 'number') ||
        (member !== undefined && /^\d+$/.test(member))) &&
      isStringType(typeAt(node.expression), checker)
    ) {
      handledAccess.add(node);
      reportInvalid('text', `String ${member ?? 'index'} uses UTF-16 code units.`, node);
    }
  }
  if (
    (ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)) &&
    !node.text.isWellFormed()
  )
    reportInvalid('uni', 'Unpaired surrogate.', node);
}

function lintAuthoringSources(
  program: ts.Program,
  checker: ts.TypeChecker,
  reporter: AnalysisReporter,
  domains: DomainHelpers,
  checks: SourceChecks
): Set<ts.Node> {
  const { reportInvalid, reportMissing } = reporter;
  const { typeAt, typeText, domsOf, requireScalar } = domains;
  const setups = collectSetupFunctions(program);
  const handledAccess = new Set<ts.Node>();
  const env: AuthoringLintEnv = {
    checker,
    setups,
    findPersistentCapture: createCaptureLookup(checker),
    reportInvalid,
    reportMissing,
    typeAt,
    typeText,
    domsOf,
    requireScalar,
    handledAccess,
  };
  const visit = (node: ts.Node) => {
    checkAuthoringCallbacks(node, env);
    checkCapturesAndScalarDomains(node, env);
    if (ts.isBinaryExpression(node)) checkBinaryOperatorDomains(node, env);
    checkStringAndUnicodeLint(node, env);
    node.forEachChild(visit);
  };
  for (const file of checks.sources) {
    // Diagnostics in trusted runtime implementation sources are suppressed by the
    // reporter, and their TypeScript diagnostics are handled separately below.
    // Traversing those files here would repeat checker work on every Program.
    if (
      isCanonicalTsPath(file.fileName, PRELUDE_PATH) ||
      file.isDeclarationFile ||
      isTrustedRuntimeImplementationSource(file)
    )
      continue;
    visit(file);
  }
  return handledAccess;
}

function collectTypescriptDiagnostics(
  program: ts.Program,
  checker: ts.TypeChecker,
  reporter: AnalysisReporter,
  handledAccess: Set<ts.Node>,
  checks: SourceChecks
): void {
  const { diagnostics, contextOf } = reporter;
  const syntactic = new Set<ts.Diagnostic>(program.getSyntacticDiagnostics());
  for (const diag of [
    ...syntactic,
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...semanticDiagnostics(program, checks),
  ]) {
    const file = diag.file;
    if (file && isTrustedRuntimeImplementationSource(file)) continue;
    const targetNode = file && diag.start !== undefined ? nodeAt(file, diag.start) : undefined,
      access = targetNode ? accessAt(targetNode) : undefined;
    if (access && handledAccess.has(access)) continue;
    let isErr = syntactic.has(diag) || DEFINITE_TS_ERRORS.has(diag.code);
    if ((diag.code === 2339 || diag.code === 2551) && access) {
      const exprType = checker.getTypeAtLocation(access.expression),
        parts = exprType.isUnion() ? exprType.types : [exprType];
      isErr =
        isOnly(typeDomains(exprType, checker), 'object') &&
        !parts.every(
          (part) =>
            checker.isTupleType(part) ||
            part.symbol?.declarations?.some(
              (d) =>
                !ts.isMappedTypeNode(d) && isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH)
            )
        );
    }
    if (
      !file ||
      isCanonicalTsPath(file.fileName, PRELUDE_PATH) ||
      (file.isDeclarationFile && !syntactic.has(diag))
    )
      isErr = false;
    diagnostics.push({
      code: typescriptDiagnosticCode(diag.code),
      ruleId: syntactic.has(diag)
        ? 'proto/typescript-syntax'
        : isErr
          ? 'proto/typescript-type'
          : 'proto/typescript-capability',
      criterion: [fnd('LANGUAGE'), fnd('DIAGNOSTICS')],
      category: isErr ? 'source-invalid' : 'compiler-missing',
      severity: isErr ? 'error' : 'info',
      message: `${isErr ? '' : 'Unresolved capability: '}${ts.flattenDiagnosticMessageText(diag.messageText, '\n')}`,
      ...(file && diag.start !== undefined
        ? { location: locationOf(file, diag.start, diag.length ?? 0) }
        : {}),
      ...(targetNode ? contextOf(targetNode) : {}),
      ...(!isErr ? { capabilityKey: `frontend/typescript-${diag.code}`, trackingRef: null } : {}),
    });
  }
}

function collectSourceClosureDiagnostics(
  program: ts.Program,
  closure: ReturnType<typeof getProtoSourceClosure>,
  diagnostics: ProtoDiagnostic[]
): void {
  const programRecord = programRecords.get(program);
  for (const miss of closure.missing) {
    const loc = programRecord?.missingLocations.get(
      `${miss.from ?? ''}\0${miss.specifier ?? miss.path ?? ''}`
    );
    diagnostics.push({
      code: DIAGNOSTIC_CODES.compilerMissing,
      ruleId: 'proto/source-closure',
      criterion: [fnd('LANGUAGE'), fnd('COMPLETE')],
      category: 'compiler-missing',
      severity: 'info',
      message: `${miss.reason} ${miss.path ?? miss.specifier ?? ''}`.trim(),
      ...(loc ? { location: loc } : {}),
      capabilityKey: 'frontend/source-closure',
      trackingRef: null,
    });
  }
}

function summarizeAnalysis(
  closure: ReturnType<typeof getProtoSourceClosure>,
  diagnostics: ProtoDiagnostic[]
): ProtoAnalysis {
  const unique = [...new Map(diagnostics.map((d) => [JSON.stringify(d), d])).values()].sort(
    (a, b) =>
      (a.location?.file ?? '\uffff').localeCompare(b.location?.file ?? '\uffff') ||
      (a.location?.line ?? 0) - (b.location?.line ?? 0) ||
      (a.location?.column ?? 0) - (b.location?.column ?? 0) ||
      a.ruleId.localeCompare(b.ruleId) ||
      a.message.localeCompare(b.message)
  );
  const hasInvalid = unique.some((d) => d.category === 'source-invalid'),
    hasMissing = !closure.complete || unique.some((d) => d.category === 'compiler-missing');
  const targets = Object.fromEntries(
    PROTO_TARGETS.map((target) => [
      target,
      hasInvalid
        ? { compilable: false, reason: 'source-invalid' }
        : hasMissing
          ? { compilable: false, reason: 'analysis-incomplete' }
          : { compilable: true },
    ])
  ) as Record<ProtoTarget, ProtoTargetAnalysis>;
  return {
    schemaVersion: 1,
    languageVersion: LANGUAGE_VERSION,
    ruleSetVersion: RULE_SET_VERSION,
    compilerVersion: COMPILER_VERSION,
    analysisComplete: !hasMissing,
    sourceValid: hasInvalid ? false : hasMissing ? null : true,
    diagnostics: unique,
    sourceClosure: closure,
    targets,
    analysisConfigurationHash: closure.configurationHash,
  };
}
