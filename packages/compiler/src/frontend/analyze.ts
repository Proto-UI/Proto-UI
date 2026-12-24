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
  enclosingFunction,
  getAuthoringExports,
  isAuthHandle,
  locationOf,
  nodeAt,
  nodeLoc,
  sourceBinding,
  unalias,
} from './ast-utils.ts';
import {
  collectSetupFunctions,
  findPersistentCapture,
  mutatedMember,
  persistentCaptureMessage,
} from './captures.ts';
import { getProtoSourceClosure, semanticDiagnostics } from './closure.ts';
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

const analysisCache = new WeakMap<
  ts.Program,
  Omit<ProtoAnalysis, 'analysisConfigurationHash' | 'selectedTarget'>
>();

export function analyzeProtoProgram(
  program: ts.Program,
  input: ProtoAnalysisOptions = {}
): ProtoAnalysis {
  if (input.target !== undefined && !PROTO_TARGETS.includes(input.target))
    throw new TypeError(`Unknown target: ${input.target}`);
  const cached = analysisCache.get(program);
  if (cached) {
    return {
      ...cached,
      analysisConfigurationHash:
        input.target === undefined
          ? cached.sourceClosure.configurationHash
          : sha256(
              canonicalJson({ ...cached.sourceClosure.configuration, selectedTarget: input.target })
            ),
      ...(input.target ? { selectedTarget: input.target } : {}),
    };
  }
  const closure = getProtoSourceClosure(program),
    checker = program.getTypeChecker();
  const diagnostics: ProtoDiagnostic[] = [],
    handledAccess = new Set<ts.Node>();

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
    message: string,
    node: ts.Node,
    extra?: { callChain?: readonly string[]; relatedNodes?: readonly ts.Node[] }
  ) => {
    if (isTrustedRuntimeImplementationSource(node.getSourceFile().fileName)) return;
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
      message,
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
    if (node && isTrustedRuntimeImplementationSource(node.getSourceFile().fileName)) return;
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
  const setups = collectSetupFunctions(program, getAuthoringExports(program));

  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const decl = sourceBinding(checker, node.expression);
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
      const capture = scope && findPersistentCapture(checker, node, scope);
      if (capture) reportInvalid('pc', persistentCaptureMessage(checker, capture), capture.write);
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

    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind,
        leftDom = domsOf(node.left),
        rightDom = domsOf(node.right),
        vague = isUnknown(leftDom) || isUnknown(rightDom) || leftDom.size > 1 || rightDom.size > 1;
      if (op === SK.AmpersandAmpersandToken || op === SK.BarBarToken) {
        requireScalar(node.left, 'boolean');
        if (!isOnly(rightDom, 'boolean'))
          reportMissing(
            'frontend/short-circuit-value-semantics',
            'Short-circuit value unresolved.',
            node
          );
      } else if (op === SK.PlusToken || op === SK.PlusEqualsToken) {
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
            `Cannot convert ${typeText(node.left)} and ${typeText(node.right)}.`,
            node
          );
      } else if (NUMERIC_OPS.has(op)) {
        const label = ts.tokenToString(op) ?? 'op';
        requireScalar(node.left, 'number', label);
        requireScalar(node.right, 'number', label);
      } else if (COMPARE_OPS.has(op)) {
        if (vague)
          reportMissing(
            'frontend/comparison-domains',
            'Comparison domains unresolved.',
            node,
            'proto/no-implicit-coercion',
            [fnd('VALUES')]
          );
        else if (isOnly(leftDom, 'string') && isOnly(rightDom, 'string'))
          reportMissing(
            'frontend/text-ordering',
            'Text ordering unadmitted.',
            node,
            'proto/text-api',
            [fnd('TEXT')]
          );
        else if (!(isOnly(leftDom, 'number') && isOnly(rightDom, 'number')))
          reportInvalid(
            'coer',
            `Cannot compare ${typeText(node.left)} and ${typeText(node.right)}.`,
            node
          );
      } else if (EQUALITY_OPS.has(op)) {
        if (
          isCompositeOperand(typeAt(node.left), checker) &&
          isCompositeOperand(typeAt(node.right), checker)
        )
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
    if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      isStringType(typeAt(node.expression), checker)
    ) {
      const member = ts.isPropertyAccessExpression(node)
        ? node.name.text
        : ts.isStringLiteralLike(node.argumentExpression)
          ? node.argumentExpression.text
          : undefined;
      const arg = ts.isElementAccessExpression(node) ? node.argumentExpression : undefined;
      if (
        member === 'length' ||
        member === 'charAt' ||
        (arg &&
          (isOnly(domsOf(arg), 'number') ||
            (ts.isStringLiteralLike(arg) && /^\d+$/.test(arg.text))))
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
    node.forEachChild(visit);
  };
  for (const file of program.getSourceFiles())
    if (!isCanonicalTsPath(file.fileName, PRELUDE_PATH) && !file.isDeclarationFile) visit(file);

  const syntactic = new Set<ts.Diagnostic>(program.getSyntacticDiagnostics());
  for (const diag of [
    ...syntactic,
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...semanticDiagnostics(program),
  ]) {
    const file = diag.file,
      targetNode = file && diag.start !== undefined ? nodeAt(file, diag.start) : undefined,
      access = targetNode ? accessAt(targetNode) : undefined;
    if (file && isTrustedRuntimeImplementationSource(file.fileName)) continue;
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
            part.symbol?.declarations?.some((d) =>
              isCanonicalTsPath(d.getSourceFile().fileName, PRELUDE_PATH)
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
  const base: Omit<ProtoAnalysis, 'analysisConfigurationHash' | 'selectedTarget'> = {
    schemaVersion: 1,
    languageVersion: LANGUAGE_VERSION,
    ruleSetVersion: RULE_SET_VERSION,
    compilerVersion: COMPILER_VERSION,
    analysisComplete: !hasMissing,
    sourceValid: hasInvalid ? false : hasMissing ? null : true,
    diagnostics: unique,
    sourceClosure: closure,
    targets,
  };
  analysisCache.set(program, base);
  return {
    ...base,
    analysisConfigurationHash:
      input.target === undefined
        ? closure.configurationHash
        : sha256(canonicalJson({ ...closure.configuration, selectedTarget: input.target })),
    ...(input.target ? { selectedTarget: input.target } : {}),
  };
}
