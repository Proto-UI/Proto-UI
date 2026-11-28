import ts from 'typescript';

const foundation = (name: string) => `C-COMPILER-FOUNDATION-0001-${name}`;

/** A language rule shared by frontend analysis and producer admission. */
export interface ValueRule {
  readonly ruleId: string;
  readonly criterion: readonly string[];
}

/** Composite values are immutable and compared through the explicit equals operation. */
export const COMPOSITE_VALUE_RULE: ValueRule = Object.freeze({
  ruleId: 'proto/composite-value-semantics',
  criterion: Object.freeze([foundation('VALUES'), foundation('EQUALITY')]),
});

/** Mutable data that outlives a segment must be declared state. */
export const PERSISTENT_CAPTURE_RULE: ValueRule = Object.freeze({
  ruleId: 'proto/persistent-capture-state',
  criterion: Object.freeze([foundation('CAPTURES')]),
});

const ASSIGNMENTS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);

export function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return ASSIGNMENTS.has(kind);
}

function unwrapParens(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression;
  return expression;
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(expression) ||
    ts.isAsExpression(expression) ||
    ts.isTypeAssertionExpression(expression) ||
    ts.isSatisfiesExpression(expression) ||
    ts.isNonNullExpression(expression)
  ) {
    expression = expression.expression;
  }
  return expression;
}

function isExpressionWrapper(node: ts.Node): boolean {
  return (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  );
}

/** Static property key spelling, aligned with producer/component-syntax.ts. */
export function staticPropertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  if (ts.isComputedPropertyName(name)) {
    const key = unwrapExpression(name.expression);
    if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key)) return key.text;
  }
  return undefined;
}

function isAssignmentTargetContainer(container: ts.Expression): boolean {
  let current: ts.Node = container;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isParenthesizedExpression(parent)) {
      current = parent;
      continue;
    }
    if (ts.isPropertyAssignment(parent) && parent.initializer === current) {
      current = parent.parent;
      continue;
    }
    if (ts.isSpreadAssignment(parent) && parent.expression === current) {
      current = parent.parent;
      continue;
    }
    if (ts.isSpreadElement(parent) && parent.expression === current) {
      current = parent.parent;
      continue;
    }
    if (ts.isArrayLiteralExpression(parent)) {
      current = parent;
      continue;
    }
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      parent.left === current
    ) {
      return true;
    }
    if (
      (ts.isForInStatement(parent) || ts.isForOfStatement(parent)) &&
      parent.initializer === current
    ) {
      return true;
    }
    return false;
  }
  return false;
}

/** True when `node` is a default-value `target = fallback` inside a destructuring assignment LHS. */
function isDestructuringDefault(node: ts.BinaryExpression): boolean {
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false;
  const parent = node.parent;
  if (ts.isPropertyAssignment(parent) && parent.initializer === node) {
    return (
      ts.isObjectLiteralExpression(parent.parent) && isAssignmentTargetContainer(parent.parent)
    );
  }
  if (ts.isArrayLiteralExpression(parent)) {
    return isAssignmentTargetContainer(parent);
  }
  return false;
}

function collectWriteTargets(expression: ts.Expression, into: ts.Expression[]): void {
  const inner = unwrapParens(expression);
  if (ts.isObjectLiteralExpression(inner)) {
    for (const prop of inner.properties) {
      if (ts.isPropertyAssignment(prop)) {
        if (
          ts.isBinaryExpression(prop.initializer) &&
          prop.initializer.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ) {
          collectWriteTargets(prop.initializer.left, into);
        } else {
          collectWriteTargets(prop.initializer, into);
        }
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        into.push(prop.name);
      } else if (ts.isSpreadAssignment(prop)) {
        collectWriteTargets(prop.expression, into);
      }
    }
    return;
  }
  if (ts.isArrayLiteralExpression(inner)) {
    for (const element of inner.elements) {
      if (ts.isOmittedExpression(element)) continue;
      if (ts.isSpreadElement(element)) {
        collectWriteTargets(element.expression, into);
      } else if (
        ts.isBinaryExpression(element) &&
        element.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        collectWriteTargets(element.left, into);
      } else {
        collectWriteTargets(element, into);
      }
    }
    return;
  }
  into.push(inner);
}

/** All leaf target expressions written by an assignment, ++/--, destructuring assignment, or for-in/of target. */
export function writtenTargets(node: ts.Node): ts.Expression[] {
  let root: ts.Expression | undefined;
  if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
    if (isDestructuringDefault(node)) return [];
    root = node.left;
  } else if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    root = node.operand;
  } else if (
    (ts.isForInStatement(node) || ts.isForOfStatement(node)) &&
    !ts.isVariableDeclarationList(node.initializer)
  ) {
    root = node.initializer;
  }
  if (!root) return [];
  const targets: ts.Expression[] = [];
  collectWriteTargets(root, targets);
  return targets;
}

/** The expression a node assigns, increments or decrements, if any. */
export function writtenTarget(node: ts.Node): ts.Expression | undefined {
  if (ts.isBinaryExpression(node) && isAssignmentOperator(node.operatorToken.kind)) {
    if (isDestructuringDefault(node)) return undefined;
    return node.left;
  }
  if (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    return node.operand;
  }
  return undefined;
}

export function enclosingFunction(node: ts.Node): ts.Node | undefined {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
    if (ts.isFunctionLike(current)) return current;
  }
  return undefined;
}

function unalias(checker: ts.TypeChecker, symbol: ts.Symbol | undefined): ts.Symbol | undefined {
  if (!symbol) return undefined;
  return symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

/** Resolve the variable symbol targeted by an identifier, including shorthand destructuring `{ n } = ...`. */
export function writeTargetSymbol(
  checker: ts.TypeChecker,
  target: ts.Identifier
): ts.Symbol | undefined {
  const symbol = ts.isShorthandPropertyAssignment(target.parent)
    ? checker.getShorthandAssignmentValueSymbol(target.parent)
    : checker.getSymbolAtLocation(target);
  return unalias(checker, symbol);
}

/** Find the VariableStatement that declares a VariableDeclaration or destructured BindingElement. */
export function variableStatementOf(declaration: ts.Declaration): ts.VariableStatement | undefined {
  let current: ts.Node | undefined = declaration;
  while (
    current &&
    (ts.isBindingElement(current) ||
      ts.isObjectBindingPattern(current) ||
      ts.isArrayBindingPattern(current))
  ) {
    current = current.parent;
  }
  if (
    current &&
    ts.isVariableDeclaration(current) &&
    ts.isVariableDeclarationList(current.parent) &&
    ts.isVariableStatement(current.parent.parent)
  ) {
    return current.parent.parent;
  }
  return undefined;
}

function collectBindingSymbols(
  checker: ts.TypeChecker,
  name: ts.BindingName,
  into: Set<ts.Symbol>
): void {
  if (ts.isIdentifier(name)) {
    const symbol = checker.getSymbolAtLocation(name);
    if (symbol) into.add(symbol);
    return;
  }
  for (const element of name.elements) {
    if (ts.isOmittedExpression(element)) continue;
    collectBindingSymbols(checker, element.name, into);
  }
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false)
  );
}

function isNonValueIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (
    (ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertyAccessExpression(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isImportClause(parent) ||
      ts.isNamespaceImport(parent)) &&
    parent.name === node
  ) {
    return true;
  }
  if (
    (ts.isLabeledStatement(parent) ||
      ts.isBreakStatement(parent) ||
      ts.isContinueStatement(parent)) &&
    parent.label === node
  ) {
    return true;
  }
  if (ts.isExportSpecifier(parent)) return true;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return true;
  if (ts.isImportSpecifier(parent) && parent.propertyName === node) return true;
  return false;
}

function directCallSite(identifier: ts.Identifier): ts.CallExpression | undefined {
  let current: ts.Expression = identifier;
  while (current.parent && ts.isParenthesizedExpression(current.parent)) {
    current = current.parent;
  }
  const parent = current.parent;
  return parent && ts.isCallExpression(parent) && parent.expression === current
    ? parent
    : undefined;
}

interface SyncCandidate {
  readonly fn: ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
  readonly callSite?: ts.CallExpression;
  readonly callers: Set<ts.Node | undefined>;
  escaped: boolean;
}

/**
 * Computes the set of functions within `scope` that execute strictly synchronously
 * inside the same segment as `scope` (never async/generator, never exported, never
 * escaping as a callback/value, and only called directly from `scope` or another
 * same-segment helper).
 */
function sameSegmentFunctions(
  checker: ts.TypeChecker,
  scope: ts.Node
): ReadonlySet<ts.Node | undefined> {
  const owner = ts.isSourceFile(scope) ? undefined : scope;
  const candidates = new Map<ts.Node, SyncCandidate>();
  const bySymbol = new Map<ts.Symbol, SyncCandidate>();

  const collectCandidates = (node: ts.Node): void => {
    if (ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      return;
    }
    if (
      node !== scope &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)) &&
      !node.asteriskToken &&
      !hasModifier(node, ts.SyntaxKind.AsyncKeyword)
    ) {
      if (ts.isFunctionDeclaration(node)) {
        if (!hasModifier(node, ts.SyntaxKind.ExportKeyword) && node.name) {
          const symbol = checker.getSymbolAtLocation(node.name);
          if (symbol) {
            const candidate: SyncCandidate = { fn: node, callers: new Set(), escaped: false };
            candidates.set(node, candidate);
            bySymbol.set(symbol, candidate);
          }
        }
      } else {
        // Check for immediate invocation (IIFE): (() => { ... })()
        let wrapped: ts.Node = node;
        while (wrapped.parent && ts.isParenthesizedExpression(wrapped.parent)) {
          wrapped = wrapped.parent;
        }
        const wrappedParent = wrapped.parent;
        if (
          wrappedParent &&
          ts.isCallExpression(wrappedParent) &&
          wrappedParent.expression === wrapped
        ) {
          const candidate: SyncCandidate = {
            fn: node,
            callSite: wrappedParent,
            callers: new Set([enclosingFunction(wrappedParent)]),
            escaped: false,
          };
          candidates.set(node, candidate);
          if (ts.isFunctionExpression(node) && node.name) {
            const selfSymbol = checker.getSymbolAtLocation(node.name);
            if (selfSymbol) bySymbol.set(selfSymbol, candidate);
          }
        } else {
          // Check for local variable binding: const helper = () => { ... };
          let expr: ts.Node = node;
          while (expr.parent && isExpressionWrapper(expr.parent)) expr = expr.parent;
          const decl = expr.parent;
          if (
            decl &&
            ts.isVariableDeclaration(decl) &&
            decl.initializer === expr &&
            ts.isIdentifier(decl.name) &&
            ts.isVariableDeclarationList(decl.parent) &&
            ts.isVariableStatement(decl.parent.parent) &&
            !hasModifier(decl.parent.parent, ts.SyntaxKind.ExportKeyword)
          ) {
            const symbol = checker.getSymbolAtLocation(decl.name);
            if (symbol) {
              const candidate: SyncCandidate = { fn: node, callers: new Set(), escaped: false };
              candidates.set(node, candidate);
              bySymbol.set(symbol, candidate);
              if (ts.isFunctionExpression(node) && node.name) {
                const selfSymbol = checker.getSymbolAtLocation(node.name);
                if (selfSymbol) bySymbol.set(selfSymbol, candidate);
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, collectCandidates);
  };
  collectCandidates(scope);

  if (bySymbol.size > 0) {
    const inspectUses = (node: ts.Node): void => {
      if (
        ts.isTypeNode(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isInterfaceDeclaration(node)
      ) {
        return;
      }
      if (ts.isExportSpecifier(node) && !node.isTypeOnly && !node.parent.parent.isTypeOnly) {
        const exported = node.propertyName ?? node.name;
        const sym = ts.isIdentifier(exported) ? writeTargetSymbol(checker, exported) : undefined;
        const candidate = sym && bySymbol.get(sym);
        if (candidate) candidate.escaped = true;
      } else if (ts.isIdentifier(node) && !isNonValueIdentifier(node)) {
        const sym = writeTargetSymbol(checker, node);
        const candidate = sym && bySymbol.get(sym);
        if (candidate) {
          const call = directCallSite(node);
          if (call) {
            candidate.callers.add(enclosingFunction(call));
          } else {
            candidate.escaped = true;
          }
        }
      }
      ts.forEachChild(node, inspectUses);
    };
    inspectUses(scope);
  }

  // Greatest fixed point: retain only helpers whose lexical parent and all call sites
  // remain within the same synchronous segment.
  const sameSegment = new Set<ts.Node | undefined>([owner]);
  for (const candidate of candidates.values()) {
    if (!candidate.escaped) sameSegment.add(candidate.fn);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of candidates.values()) {
      if (!sameSegment.has(candidate.fn)) continue;
      if (
        !sameSegment.has(enclosingFunction(candidate.fn)) ||
        (candidate.callSite && !sameSegment.has(enclosingFunction(candidate.callSite))) ||
        [...candidate.callers].some((caller) => !sameSegment.has(caller))
      ) {
        sameSegment.delete(candidate.fn);
        changed = true;
      }
    }
  }
  return sameSegment;
}

/**
 * Finds a write to a `let` declared in `scope` (a setup function or module) that happens
 * outside the same synchronous segment (e.g. inside an escaping or persistent callback such
 * as render, action, derive, task, effect, exported function, or returned closure).
 * Synchronous same-segment helpers called only within `scope` are permitted per CAPTURES.
 */
export function persistentCaptureWrite(
  checker: ts.TypeChecker,
  statement: ts.VariableStatement,
  scope: ts.Node
): ts.Node | undefined {
  if (!(statement.declarationList.flags & ts.NodeFlags.Let)) return undefined;
  const symbols = new Set<ts.Symbol>();
  for (const declaration of statement.declarationList.declarations) {
    collectBindingSymbols(checker, declaration.name, symbols);
  }
  if (!symbols.size) return undefined;
  const sameSegment = sameSegmentFunctions(checker, scope);
  let found: ts.Node | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    const targets = writtenTargets(node);
    for (const target of targets) {
      if (!ts.isIdentifier(target)) continue;
      const symbol = writeTargetSymbol(checker, target);
      if (symbol && symbols.has(symbol) && !sameSegment.has(enclosingFunction(node))) {
        found = node;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

/** The definePrototype setup member is the declaration phase rather than an invocation. */
export function isSetupFunction(fn: ts.Node): boolean {
  if (ts.isMethodDeclaration(fn)) return staticPropertyName(fn.name) === 'setup';
  let current: ts.Node = fn;
  while (current.parent && isExpressionWrapper(current.parent)) current = current.parent;
  const parent = current.parent;
  return (
    !!parent &&
    ts.isPropertyAssignment(parent) &&
    parent.initializer === current &&
    staticPropertyName(parent.name) === 'setup'
  );
}

/** Collect all function bodies bound to a `setup` property/method (including quoted/computed keys and local aliases) in `file`. */
export function setupFunctionsInFile(
  checker: ts.TypeChecker,
  file: ts.SourceFile
): ReadonlySet<ts.Node> {
  const result = new Set<ts.Node>();
  const resolveFunction = (
    expr: ts.Expression,
    seen = new Set<ts.Symbol>()
  ): ts.Node | undefined => {
    const inner = unwrapExpression(expr);
    if (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) return inner;
    if (!ts.isIdentifier(inner)) return undefined;
    const symbol = writeTargetSymbol(checker, inner);
    if (!symbol || seen.has(symbol)) return undefined;
    seen.add(symbol);
    const fnDecl = symbol.declarations?.find(
      (decl): decl is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(decl) && decl.body !== undefined && decl.getSourceFile() === file
    );
    if (fnDecl) return fnDecl;
    const decl = symbol.valueDeclaration;
    if (
      decl &&
      ts.isVariableDeclaration(decl) &&
      decl.initializer &&
      decl.getSourceFile() === file &&
      ts.isVariableDeclarationList(decl.parent) &&
      (decl.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      return resolveFunction(decl.initializer, seen);
    }
    return undefined;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      for (const prop of node.properties) {
        if (ts.isMethodDeclaration(prop) && staticPropertyName(prop.name) === 'setup') {
          result.add(prop);
        } else if (ts.isPropertyAssignment(prop) && staticPropertyName(prop.name) === 'setup') {
          const resolved = resolveFunction(prop.initializer);
          if (resolved) result.add(resolved);
        } else if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'setup') {
          const resolved = resolveFunction(prop.name);
          if (resolved) result.add(resolved);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return result;
}

/** Composite data types: records, presence and tagged values (not text literals). */
export function isCompositeKind(kind: string | undefined): boolean {
  return kind === 'record' || kind === 'presence' || kind === 'tagged';
}

/** A member or element written by assignment, destructuring assignment, ++/--, for-in/of, or delete. */
export function mutatedMember(node: ts.Node): ts.Expression | undefined {
  if (ts.isDeleteExpression(node)) {
    const inner = unwrapParens(node.expression);
    return ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)
      ? inner
      : undefined;
  }
  return writtenTargets(node).find(
    (target) => ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)
  );
}

/** The scope whose `let` bindings outlive an invocation: the module or a setup function. */
export function persistentScope(
  statement: ts.VariableStatement,
  setupFunctions?: ReadonlySet<ts.Node>
): ts.Node | undefined {
  const owner = enclosingFunction(statement);
  if (owner === undefined) return statement.getSourceFile();
  return isSetupFunction(owner) || setupFunctions?.has(owner) ? owner : undefined;
}

const PRIMITIVE_FLAGS =
  ts.TypeFlags.BooleanLike |
  ts.TypeFlags.NumberLike |
  ts.TypeFlags.StringLike |
  ts.TypeFlags.BigIntLike |
  ts.TypeFlags.ESSymbolLike |
  ts.TypeFlags.Null |
  ts.TypeFlags.Undefined |
  ts.TypeFlags.Void |
  ts.TypeFlags.Never;

function hasPrimitiveConstituent(type: ts.Type, seen: Set<ts.Type>): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if (type.flags & PRIMITIVE_FLAGS) return true;
  if (type.isIntersection()) {
    return type.types.some((part) => hasPrimitiveConstituent(part, new Set(seen)));
  }
  if (type.isUnion()) {
    return type.types.every((part) => hasPrimitiveConstituent(part, new Set(seen)));
  }
  return false;
}

/** True when the type is, or may be, an object value other than an authoring handle. */
export function compositeOperand(
  type: ts.Type,
  handle: (constituent: ts.Type) => boolean,
  seen = new Set<ts.Type>()
): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  if (type.isUnion()) {
    return type.types.some((constituent) => compositeOperand(constituent, handle, new Set(seen)));
  }
  if (type.isIntersection()) {
    if (handle(type) || hasPrimitiveConstituent(type, new Set())) return false;
    return type.types.some((constituent) => compositeOperand(constituent, handle, new Set(seen)));
  }
  if (type.flags & ts.TypeFlags.TypeParameter) {
    const constraint = type.getConstraint();
    return constraint ? compositeOperand(constraint, handle, seen) : false;
  }
  return (type.flags & ts.TypeFlags.Object) !== 0 && !handle(type);
}
