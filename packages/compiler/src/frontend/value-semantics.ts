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
    if (isExpressionWrapper(parent)) {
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
  const inner = unwrapExpression(expression);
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

/** Find the VariableDeclarationList that declares a VariableDeclaration or destructured BindingElement (including `for (let ...)`). */
export function variableDeclarationListOf(
  declaration: ts.Declaration
): ts.VariableDeclarationList | undefined {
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
    ts.isVariableDeclarationList(current.parent)
  ) {
    return current.parent;
  }
  return undefined;
}

/** Find the VariableStatement that declares a VariableDeclaration or destructured BindingElement. */
export function variableStatementOf(declaration: ts.Declaration): ts.VariableStatement | undefined {
  const list = variableDeclarationListOf(declaration);
  return list && ts.isVariableStatement(list.parent) ? list.parent : undefined;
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
  while (current.parent && isExpressionWrapper(current.parent)) {
    current = current.parent as ts.Expression;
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
 * escaping as a callback/value, and only called directly—including through casts
 * or non-escaping local `const` aliases—from `scope` or another same-segment helper).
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
        // Check for immediate invocation (IIFE): (() => { ... })() or ((() => { ... }) as () => void)()
        let wrapped: ts.Node = node;
        while (wrapped.parent && isExpressionWrapper(wrapped.parent)) {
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

  const aliasInitializers = new Set<ts.Identifier>();
  if (bySymbol.size > 0) {
    const constAliases: ts.VariableDeclaration[] = [];
    const collectConstAliases = (node: ts.Node): void => {
      if (
        ts.isTypeNode(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isInterfaceDeclaration(node)
      ) {
        return;
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        ts.isVariableDeclarationList(node.parent) &&
        (node.parent.flags & ts.NodeFlags.Const) !== 0 &&
        !(
          node.parent.parent &&
          ts.isVariableStatement(node.parent.parent) &&
          hasModifier(node.parent.parent, ts.SyntaxKind.ExportKeyword)
        )
      ) {
        constAliases.push(node);
      }
      ts.forEachChild(node, collectConstAliases);
    };
    collectConstAliases(scope);

    let aliasAdded = true;
    while (aliasAdded) {
      aliasAdded = false;
      for (const decl of constAliases) {
        const aliasSymbol = checker.getSymbolAtLocation(decl.name);
        if (!aliasSymbol || bySymbol.has(aliasSymbol)) continue;
        const init = unwrapExpression(decl.initializer!);
        if (!ts.isIdentifier(init)) continue;
        const targetSymbol = writeTargetSymbol(checker, init);
        const candidate = targetSymbol && bySymbol.get(targetSymbol);
        if (!candidate) continue;
        bySymbol.set(aliasSymbol, candidate);
        aliasInitializers.add(init);
        candidate.callers.add(enclosingFunction(decl));
        aliasAdded = true;
      }
    }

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
          if (aliasInitializers.has(node)) {
            // Tracked non-exported const alias initializer; the alias itself is inspected via bySymbol.
          } else {
            const call = directCallSite(node);
            if (call) {
              candidate.callers.add(enclosingFunction(call));
            } else {
              candidate.escaped = true;
            }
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

/** A write that keeps a `let` binding alive past its segment, and the identifier it targets. */
export interface PersistentCapture {
  readonly write: ts.Node;
  readonly target: ts.Identifier;
}

/**
 * Finds a write to a `let` declared in `scope` (a setup function or module) that happens
 * outside the same synchronous segment (e.g. inside an escaping or persistent callback such
 * as render, action, derive, task, effect, exported function, or returned closure).
 * Synchronous same-segment helpers called only within `scope` are permitted per CAPTURES.
 */
export function persistentCaptureWrite(
  checker: ts.TypeChecker,
  declaration: ts.VariableStatement | ts.VariableDeclarationList,
  scope: ts.Node
): PersistentCapture | undefined {
  const list = ts.isVariableStatement(declaration) ? declaration.declarationList : declaration;
  if (!(list.flags & ts.NodeFlags.Let)) return undefined;
  const symbols = new Set<ts.Symbol>();
  for (const item of list.declarations) {
    collectBindingSymbols(checker, item.name, symbols);
  }
  if (!symbols.size) return undefined;
  const sameSegment = sameSegmentFunctions(checker, scope);
  let found: PersistentCapture | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    const targets = writtenTargets(node);
    for (const target of targets) {
      if (!ts.isIdentifier(target)) continue;
      const symbol = writeTargetSymbol(checker, target);
      if (symbol && symbols.has(symbol) && !sameSegment.has(enclosingFunction(node))) {
        found = { write: node, target };
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(scope);
  return found;
}

/**
 * Scans any `let` declarations directly owned by `scope` inside `statement` (including
 * `VariableStatement`, `for (let ...)`, `for (let ... of/in ...)`, and nested blocks)
 * for persistent captures written outside `scope`'s synchronous segment.
 */
export function persistentCaptureInStatement(
  checker: ts.TypeChecker,
  statement: ts.Statement,
  scope: ts.Node
): PersistentCapture | undefined {
  const owner = ts.isSourceFile(scope) ? undefined : scope;
  let found: PersistentCapture | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isFunctionLike(node) && node !== scope) return;
    if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0) {
      if (enclosingFunction(node) === owner) {
        const capture = persistentCaptureWrite(checker, node, scope);
        if (capture) {
          found = capture;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(statement);
  return found;
}

function resolveOriginSymbol(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  seen = new Set<ts.Symbol>()
): ts.Symbol | undefined {
  const node = unwrapExpression(expression);
  let symbol: ts.Symbol | undefined;
  if (ts.isIdentifier(node)) {
    symbol = writeTargetSymbol(checker, node);
  } else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    let key: string | undefined;
    if (ts.isPropertyAccessExpression(node)) {
      key = node.name.text;
    } else if (node.argumentExpression) {
      const arg = unwrapExpression(node.argumentExpression);
      if (ts.isStringLiteralLike(arg) || ts.isNumericLiteral(arg)) key = arg.text;
    }
    if (key !== undefined) {
      const receiver = resolveOriginSymbol(checker, node.expression, seen);
      if (receiver?.declarations?.some(ts.isSourceFile)) {
        const exported = checker.getExportsOfModule(receiver).find((item) => item.name === key);
        if (exported) symbol = unalias(checker, exported);
      }
    }
  }
  if (!symbol || seen.has(symbol)) return undefined;
  const decl = symbol.valueDeclaration;
  if (
    decl &&
    ts.isVariableDeclaration(decl) &&
    decl.initializer &&
    ts.isVariableDeclarationList(decl.parent) &&
    (decl.parent.flags & ts.NodeFlags.Const) !== 0
  ) {
    seen.add(symbol);
    return resolveOriginSymbol(checker, decl.initializer, seen) ?? symbol;
  }
  if (decl && ts.isExportAssignment(decl) && !decl.isExportEquals) {
    seen.add(symbol);
    return resolveOriginSymbol(checker, decl.expression, seen) ?? symbol;
  }
  return symbol;
}

function resolveObjectLiteral(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  seen = new Set<ts.Symbol>()
): ts.ObjectLiteralExpression | undefined {
  const inner = unwrapExpression(expression);
  if (ts.isObjectLiteralExpression(inner)) return inner;
  const symbol = resolveOriginSymbol(checker, inner);
  if (!symbol || seen.has(symbol)) return undefined;
  seen.add(symbol);
  const decl = symbol.valueDeclaration;
  if (
    decl &&
    ts.isVariableDeclaration(decl) &&
    decl.initializer &&
    ts.isVariableDeclarationList(decl.parent) &&
    (decl.parent.flags & ts.NodeFlags.Const) !== 0
  ) {
    return resolveObjectLiteral(checker, decl.initializer, seen);
  }
  if (decl && ts.isExportAssignment(decl) && !decl.isExportEquals) {
    return resolveObjectLiteral(checker, decl.expression, seen);
  }
  return undefined;
}

function resolveFunctionValue(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  seen = new Set<ts.Symbol>()
): ts.Node | undefined {
  const inner = unwrapExpression(expression);
  if (ts.isArrowFunction(inner) || ts.isFunctionExpression(inner)) return inner;
  const symbol = resolveOriginSymbol(checker, inner);
  if (!symbol || seen.has(symbol)) return undefined;
  seen.add(symbol);
  const fnDecl = symbol.declarations?.find(
    (decl): decl is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(decl) && decl.body !== undefined
  );
  if (fnDecl) return fnDecl;
  const decl = symbol.valueDeclaration;
  if (decl && (ts.isArrowFunction(decl) || ts.isFunctionExpression(decl))) return decl;
  if (
    decl &&
    ts.isVariableDeclaration(decl) &&
    decl.initializer &&
    ts.isVariableDeclarationList(decl.parent) &&
    (decl.parent.flags & ts.NodeFlags.Const) !== 0
  ) {
    return resolveFunctionValue(checker, decl.initializer, seen);
  }
  if (decl && ts.isExportAssignment(decl) && !decl.isExportEquals) {
    return resolveFunctionValue(checker, decl.expression, seen);
  }
  return undefined;
}

/**
 * Collect all function bodies bound to the `setup` member of a resolved authoring
 * `definePrototype(...)` call across all source files in `program`.
 * Ordinary non-Proto objects with a `setup` method are intentionally excluded.
 */
export function setupFunctionsInProgram(
  program: ts.Program,
  authoringPath: string
): ReadonlySet<ts.Node> {
  const result = new Set<ts.Node>();
  const checker = program.getTypeChecker();
  const authoring = program.getSourceFile(authoringPath);
  const authoringModule = authoring && checker.getSymbolAtLocation(authoring);
  if (!authoringModule) return result;
  const definitions = new Set(
    checker
      .getExportsOfModule(authoringModule)
      .filter((item) => item.name === 'definePrototype' || item.name === 'defineAsHook')
      .map((item) => unalias(checker, item)!)
  );

  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.arguments.length >= 1 &&
      definitions.has(resolveOriginSymbol(checker, node.expression)!)
    ) {
      const config = resolveObjectLiteral(checker, node.arguments[0]!);
      if (config) {
        for (const prop of config.properties) {
          if (ts.isMethodDeclaration(prop) && staticPropertyName(prop.name) === 'setup') {
            result.add(prop);
          } else if (ts.isPropertyAssignment(prop) && staticPropertyName(prop.name) === 'setup') {
            const resolved = resolveFunctionValue(checker, prop.initializer);
            if (resolved) result.add(resolved);
          } else if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'setup') {
            const resolved = resolveFunctionValue(checker, prop.name);
            if (resolved) result.add(resolved);
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  for (const file of program.getSourceFiles()) {
    if (!file.isDeclarationFile) visit(file);
  }
  return result;
}

/** Composite data types: records, presence and tagged values (not text literals). */
export function isCompositeKind(kind: string | undefined): boolean {
  return kind === 'text-list' || kind === 'record' || kind === 'presence' || kind === 'tagged';
}

/** A member or element written by assignment, destructuring assignment, ++/--, for-in/of, or delete. */
export function mutatedMember(node: ts.Node): ts.Expression | undefined {
  if (ts.isDeleteExpression(node)) {
    const inner = unwrapExpression(node.expression);
    return ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)
      ? inner
      : undefined;
  }
  return writtenTargets(node).find(
    (target) => ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)
  );
}

/** The scope whose `let` bindings outlive an invocation: the module or a resolved definePrototype setup function. */
export function persistentScope(
  node: ts.VariableStatement | ts.VariableDeclarationList,
  setupFunctions: ReadonlySet<ts.Node>
): ts.Node | undefined {
  const owner = enclosingFunction(node);
  if (owner === undefined) return node.getSourceFile();
  return setupFunctions.has(owner) ? owner : undefined;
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

const AUTHORED_CLOSURES: Readonly<Record<string, string>> = {
  action: 'action',
  task: 'task',
  derive: 'derivation',
  provide: 'Context provider',
};

function functionName(fn: ts.Node): string | undefined {
  const own = (fn as ts.FunctionLikeDeclaration).name;
  if (own && (ts.isIdentifier(own) || ts.isStringLiteralLike(own))) return own.text;
  const parent = fn.parent;
  if (
    (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) &&
    parent.initializer === fn
  ) {
    const name = parent.name;
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
  }
  return undefined;
}

/** A reader-facing name for the closure that owns a write or read. */
function describeClosure(fn: ts.Node | undefined): string {
  if (!fn) return 'module initialization';
  const parent = fn.parent;
  if (ts.isCallExpression(parent) && parent.arguments.some((argument) => argument === fn)) {
    const callee = parent.expression;
    const kind = ts.isPropertyAccessExpression(callee)
      ? AUTHORED_CLOSURES[callee.name.text]
      : undefined;
    const label = parent.arguments[0];
    if (kind) return label && ts.isStringLiteralLike(label) ? `${kind} "${label.text}"` : kind;
  }
  if (ts.isReturnStatement(parent)) {
    const owner = enclosingFunction(parent);
    if (owner && functionName(owner) === 'setup') return 'the view';
  }
  const name = functionName(fn);
  if (name === 'setup') return 'setup';
  if (name) return `function "${name}"`;
  const { line } = fn.getSourceFile().getLineAndCharacterOfPosition(fn.getStart());
  return `the closure on line ${line + 1}`;
}

/** True when `reference` only receives a value from a plain `=` assignment. */
function isPlainAssignmentTarget(reference: ts.Identifier): boolean {
  let outer: ts.Node = ts.isShorthandPropertyAssignment(reference.parent)
    ? reference.parent
    : reference;
  for (;;) {
    const parent: ts.Node = outer.parent;
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isTypeAssertionExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isObjectLiteralExpression(parent) ||
      ts.isArrayLiteralExpression(parent) ||
      (ts.isPropertyAssignment(parent) && parent.initializer === outer)
    ) {
      outer = parent;
      continue;
    }
    return (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      parent.left === outer
    );
  }
}

/** Closures in the declaring file that read `symbol`, in source order. */
function readingClosures(
  checker: ts.TypeChecker,
  symbol: ts.Symbol,
  declaration: ts.Declaration
): (ts.Node | undefined)[] {
  const closures: (ts.Node | undefined)[] = [];
  const name = (declaration as ts.VariableDeclaration).name;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node !== name && !isPlainAssignmentTarget(node)) {
      if (writeTargetSymbol(checker, node) === symbol) closures.push(enclosingFunction(node));
    }
    ts.forEachChild(node, visit);
  };
  visit(declaration.getSourceFile());
  return closures;
}

/**
 * The PUI_PERSISTENT_CAPTURE message for a capture found by `persistentCaptureWrite`. It names the
 * captured binding, the closure that writes it and a later closure that reads it, then the
 * migration, so lint and the producer report the same text. The binding is the target the
 * detection matched, not another identifier written by the same destructuring assignment.
 */
export function persistentCaptureMessage(
  checker: ts.TypeChecker,
  capture: PersistentCapture
): string {
  const migration = 'Declare it with def.state.define and write it through run.set or task.set.';
  const { write, target } = capture;
  const symbol = writeTargetSymbol(checker, target);
  const declaration = symbol?.valueDeclaration;
  if (!symbol || !declaration) {
    return `This binding outlives the writing invocation and is visible to later invocations. ${migration}`;
  }
  const owner = enclosingFunction(declaration);
  const writer = enclosingFunction(write);
  const readers = readingClosures(checker, symbol, declaration);
  const other = readers.find((reader) => reader !== writer && reader !== owner);
  const reads =
    other !== undefined
      ? ` and read by ${describeClosure(other)}`
      : readers.includes(writer)
        ? ' and read by its next invocation'
        : '';
  const kind = owner ? 'Setup binding' : 'Module binding';
  return `${kind} "${target.text}" is written by ${describeClosure(writer)}${reads}, so it outlives one synchronous segment. ${migration}`;
}
