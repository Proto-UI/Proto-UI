import ts from 'typescript';

export function unwrap(node: ts.Node): ts.Node {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

export function outerTransparent(node: ts.Node): ts.Node {
  let current = node;
  while (
    current.parent &&
    (ts.isParenthesizedExpression(current.parent) ||
      ts.isAsExpression(current.parent) ||
      ts.isTypeAssertionExpression(current.parent) ||
      ts.isNonNullExpression(current.parent) ||
      ts.isSatisfiesExpression(current.parent)) &&
    current.parent.expression === current
  ) {
    current = current.parent;
  }
  return current;
}

export function nodeWithin(
  node: ts.Node | null | undefined,
  ancestor: ts.Node | null | undefined
): boolean {
  if (!ancestor) return false;
  for (let current: ts.Node | null | undefined = node; current; current = current.parent) {
    if (current === ancestor) return true;
  }
  return false;
}

export function hasFunctionBody(
  node: ts.Node | null | undefined
): node is ts.FunctionLikeDeclaration & { readonly body: ts.ConciseBody } {
  return (
    !!node &&
    (ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)) &&
    node.body !== undefined
  );
}

/** A statically-known property key; dynamic indexes return null. */
export function memberName(node: ts.Node): string | null {
  const target = unwrap(node);
  if (ts.isPropertyAccessExpression(target)) return target.name.text;
  if (ts.isElementAccessExpression(target)) {
    const argument = target.argumentExpression;
    return argument && (ts.isStringLiteralLike(argument) || ts.isNumericLiteral(argument))
      ? argument.text
      : null;
  }
  return null;
}

export function memberOwner(node: ts.Node): ts.Expression | null {
  const target = unwrap(node);
  return ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target)
    ? target.expression
    : null;
}

/**
 * Whether a write may be skipped at runtime. A branch the source decides
 * statically executes exactly as written; anything else has to keep whatever
 * the name held before it.
 */
export function isConditionallyReached(
  node: ts.Node,
  definitelyReachedLogicalAssignments?: WeakSet<ts.Node>
): boolean {
  if (
    ts.isOptionalChain(node) ||
    (ts.isDeleteExpression(node) && ts.isOptionalChain(node.expression))
  ) {
    return true;
  }
  for (
    let child: ts.Node = node, parent = node.parent;
    parent;
    child = parent, parent = parent.parent
  ) {
    if (ts.isFunctionLike(parent)) return false;
    if (ts.isIfStatement(parent)) {
      if (child === parent.expression) continue;
      if (child === parent.thenStatement && parent.expression.kind === ts.SyntaxKind.TrueKeyword) {
        continue;
      }
      if (child === parent.elseStatement && parent.expression.kind === ts.SyntaxKind.FalseKeyword) {
        continue;
      }
      return true;
    }
    if (ts.isConditionalExpression(parent)) {
      if (child !== parent.condition) return true;
      continue;
    }
    if (
      ts.isSwitchStatement(parent) ||
      ts.isCaseBlock(parent) ||
      ts.isCaseClause(parent) ||
      ts.isDefaultClause(parent) ||
      ts.isTryStatement(parent) ||
      ts.isCatchClause(parent)
    ) {
      return true;
    }
    if (ts.isForStatement(parent)) {
      if (child === parent.statement || child === parent.incrementor) return true;
      continue;
    }
    if (ts.isForOfStatement(parent) || ts.isForInStatement(parent) || ts.isWhileStatement(parent)) {
      if (child === parent.statement) return true;
      continue;
    }
    if (ts.isOptionalChain(parent)) {
      if (child !== parent.expression) return true;
      continue;
    }
    if (ts.isBinaryExpression(parent)) {
      const operator = parent.operatorToken.kind;
      const shortCircuits =
        operator === ts.SyntaxKind.AmpersandAmpersandToken ||
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandEqualsToken ||
        operator === ts.SyntaxKind.BarBarEqualsToken ||
        operator === ts.SyntaxKind.QuestionQuestionEqualsToken;
      if (
        shortCircuits &&
        child === parent.right &&
        !definitelyReachedLogicalAssignments?.has(parent)
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Every edge at the latest position at or before `at`, plus everything an
 * earlier position still contributes because the later write may be skipped.
 */
export function visibleEdges<T extends { at: number; conditional?: boolean }>(
  edges: readonly T[],
  at: number
): T[] {
  const candidates = edges.filter((edge) => edge.at <= at);
  if (candidates.length === 0) return [];
  const positions = [...new Set(candidates.map((edge) => edge.at))].sort((a, b) => b - a);
  const selected: T[] = [];
  for (const position of positions) {
    const group = candidates.filter((edge) => edge.at === position);
    selected.push(...group);
    if (!group.every((edge) => edge.conditional)) break;
  }
  return selected;
}

export function enclosingFunction(node: ts.Node | null | undefined): ts.Node | null {
  return node ? (ts.findAncestor(node, (candidate) => ts.isFunctionLike(candidate)) ?? null) : null;
}

/**
 * `(() => { … })()` runs where it is written, so its writes are ordered. An
 * async function may suspend before the write and a generator does not run its
 * body on the call at all, so neither is ordered however it is invoked.
 */
export function runsInPlace(fn: ts.Node): boolean {
  if (!ts.isFunctionLike(fn)) return false;
  if ('asteriskToken' in fn && fn.asteriskToken) return false;
  if (
    ts.canHaveModifiers(fn) &&
    ts.getModifiers(fn)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
  ) {
    return false;
  }
  let node: ts.Node = fn;
  while (node.parent && ts.isParenthesizedExpression(node.parent)) node = node.parent;
  return Boolean(
    node.parent && ts.isCallExpression(node.parent) && node.parent.expression === node
  );
}

/**
 * Whether a statement may hand control somewhere else before finishing. Nested
 * functions are skipped: their `return` belongs to them, not to this sequence.
 */
export function mayCompleteAbruptly(node: ts.Node): boolean {
  let found = false;
  const visit = (current: ts.Node): void => {
    if (found || ts.isFunctionLike(current)) return;
    if (
      ts.isReturnStatement(current) ||
      ts.isThrowStatement(current) ||
      ts.isBreakStatement(current) ||
      ts.isContinueStatement(current)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(current, visit);
  };
  visit(node);
  return found;
}

/**
 * Whether a write is guaranteed to have run by the time `boundary` returns.
 * Being called synchronously proves the function starts, not that this write is
 * reached.
 */
export function reachedInPlace(node: ts.Node, boundary: ts.Node): boolean {
  let child: ts.Node = node;
  for (let parent = node.parent; parent; child = parent, parent = parent.parent) {
    if (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent)) {
      for (const statement of parent.statements) {
        if (statement === child) break;
        if (mayCompleteAbruptly(statement)) return false;
      }
    }
    if (parent === boundary) break;
  }
  return true;
}

export function isDeferredWrite(node: ts.Node, readFunction: ts.Node | null): boolean {
  const writing = enclosingFunction(node);
  if (writing === readFunction) return false;
  if (!writing || !runsInPlace(writing)) return true;
  return !reachedInPlace(node, writing);
}

/** Every runtime branch of a conditional, whether or not this recognizes it. */
export function conditionalLeafCount(node: ts.Node): number {
  const value = unwrap(node);
  if (!ts.isConditionalExpression(value)) return 1;
  return conditionalLeafCount(value.whenTrue) + conditionalLeafCount(value.whenFalse);
}

export function isConstList(list: ts.Node): boolean {
  return (
    ts.isVariableDeclarationList(list) &&
    (list.flags & ts.NodeFlags.BlockScoped) === ts.NodeFlags.Const
  );
}

export function isVarList(list: ts.Node): boolean {
  return ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.BlockScoped) === 0;
}

export function isLoopStatement(
  node: ts.Node
): node is ts.ForStatement | ts.ForOfStatement | ts.ForInStatement {
  return ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node);
}

/** `var` binds to the function however deeply the declaration is nested. */
export function functionScope<
  S extends { readonly parent: S | null; readonly node: ts.Node | null },
>(scope: S): S {
  for (let current: S | null = scope; current; current = current.parent) {
    const node = current.node;
    if (!node || !current.parent) return current;
    if (ts.isSourceFile(node) || ts.isFunctionLike(node)) return current;
    if (node.parent && ts.isFunctionLike(node.parent)) return current;
  }
  return scope;
}

/** The scope a name is already bound in, so an assignment does not shadow it. */
export function findDeclaringScope<
  S extends { readonly parent: S | null; readonly bindings: ReadonlyMap<string, unknown> },
>(scope: S | null, name: string): S | null {
  for (let current: S | null = scope; current; current = current.parent) {
    if (current.bindings.has(name)) return current;
  }
  return null;
}
