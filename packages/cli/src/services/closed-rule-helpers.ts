import ts from 'typescript';
import { isConstList, unwrap } from './ast-utils.js';
import { createHookSourceModuleContext, type HookSourceModule } from './hook-source-module.js';
import { type HookSourceSummaryContext } from './hook-source-summary.js';
const dynamicParameterSources = new WeakMap<ts.SourceFile, boolean>();

/** Only an actual missing call argument can introduce this fact. A default,
 * rest/destructured binding or a write in any deferred closure can change it;
 * direct eval can write the lexical binding without an authored assignment.
 * External modules also exclude sloppy-mode arguments/parameter aliasing. */
export function canKeepOmittedParameter(
  parameter: ts.ParameterDeclaration,
  summary: HookSourceSummaryContext
): boolean {
  if (
    !ts.isIdentifier(parameter.name) ||
    parameter.initializer ||
    parameter.dotDotDotToken ||
    !ts.isExternalModule(parameter.getSourceFile()) ||
    summary.resolveStableSourceBinding(parameter.name) !== parameter
  )
    return false;
  const source = parameter.getSourceFile();
  let dynamic = dynamicParameterSources.get(source);
  if (dynamic === undefined) {
    dynamic = false;
    const visit = (node: ts.Node): void => {
      if (dynamic || ts.isTypeNode(node)) return;
      if (
        ts.isWithStatement(node) ||
        (ts.isCallExpression(node) &&
          ts.isIdentifier(unwrap(node.expression)) &&
          (unwrap(node.expression) as ts.Identifier).text === 'eval')
      ) {
        dynamic = true;
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    dynamicParameterSources.set(source, dynamic);
  }
  return !dynamic;
}

/** Truthiness of a captured omission, bound to this exact lexical parameter.
 * A same-spelled callback parameter must not borrow its caller's absence. */
export function omittedParameterConditionOutcome(
  node: ts.Node,
  summary: HookSourceSummaryContext,
  captured: (name: string) => ts.Node | undefined
): boolean | null {
  const value = unwrap(node);
  if (ts.isIdentifier(value)) {
    const parameter = captured(value.text);
    return parameter &&
      ts.isParameter(parameter) &&
      summary.resolveStableSourceBinding(value) === parameter
      ? false
      : null;
  }
  if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken) {
    const result = omittedParameterConditionOutcome(value.operand, summary, captured);
    return result === null ? null : !result;
  }
  return null;
}

/** A primitive captured by value, never a State, object or function capability. */
export type ClosedRuleScalar = Readonly<{
  value: string | number | boolean | null | undefined;
}>;

/** An iteration value is a separate capability from a stable source binding.
 * Only this const binding's actual inline primitive row may supply it. Nothing
 * here certifies a shared array, a compound row, a State or an escaped callback.
 * Each caller owns these facts for its immutable source instances. */
export function createClosedRuleIterationScalarProof(): (
  reference: ts.Identifier,
  declaration: ts.Node | undefined,
  row: ts.Expression | undefined,
  origin: ts.Node
) => ClosedRuleScalar | null {
  const modules = createHookSourceModuleContext();
  const sources = new WeakMap<ts.SourceFile, HookSourceModule>();
  const loops = new WeakMap<ts.ForOfStatement, boolean>();
  const passiveRow = (expression: ts.Node): boolean => {
    const value = unwrap(expression);
    return (
      ts.isStringLiteralLike(value) ||
      ts.isNumericLiteral(value) ||
      value.kind === ts.SyntaxKind.TrueKeyword ||
      value.kind === ts.SyntaxKind.FalseKeyword ||
      value.kind === ts.SyntaxKind.NullKeyword ||
      (ts.isPrefixUnaryExpression(value) &&
        (value.operator === ts.SyntaxKind.PlusToken ||
          value.operator === ts.SyntaxKind.MinusToken) &&
        ts.isNumericLiteral(unwrap(value.operand)))
    );
  };
  const directRead = (origin: ts.Node, loop: ts.ForOfStatement): boolean => {
    let callbacks = 0;
    for (let node: ts.Node | undefined = origin; node && node !== loop; node = node.parent) {
      if (node === loop.statement) return true;
      if (!ts.isFunctionLike(node)) continue;
      // The ordinary closed-When proof checks this callback's builder and
      // returned expression separately. No arbitrary deferred function may
      // borrow its enclosing loop's activation (including through an alias).
      const property: ts.Node = node.parent;
      if (
        ++callbacks > 1 ||
        !ts.isArrowFunction(node) ||
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
        !ts.isPropertyAssignment(property) ||
        property.initializer !== node ||
        !ts.isIdentifier(property.name) ||
        property.name.text !== 'when'
      )
        return false;
    }
    return false;
  };
  return (reference, declaration, row, origin) => {
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isIdentifier(declaration.name) ||
      declaration.initializer ||
      !row ||
      !passiveRow(row)
    )
      return null;
    const list = declaration.parent;
    if (
      !ts.isVariableDeclarationList(list) ||
      !isConstList(list) ||
      list.declarations.length !== 1 ||
      !ts.isForOfStatement(list.parent) ||
      list.parent.initializer !== list ||
      list.parent.awaitModifier
    )
      return null;
    const loop = list.parent;
    const iterable = unwrap(loop.expression);
    if (
      !ts.isArrayLiteralExpression(iterable) ||
      !iterable.elements.includes(row) ||
      !iterable.elements.every(passiveRow) ||
      !directRead(origin, loop)
    )
      return null;
    const source = declaration.getSourceFile();
    if (reference.getSourceFile() !== source || origin.getSourceFile() !== source) return null;
    let module = sources.get(source);
    if (!module) {
      modules.registerSource(source);
      module = modules.moduleForSource(source);
      sources.set(source, module);
    }
    if (modules.resolveReference(reference, module)?.declaration !== declaration) return null;
    let closed = loops.get(loop);
    if (closed === undefined) {
      closed = true;
      const owner = ts.findAncestor(loop, ts.isFunctionLike);
      if (
        owner &&
        ((ts.canHaveModifiers(owner) &&
          ts
            .getModifiers(owner)
            ?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) ||
          ('asteriskToken' in owner && owner.asteriskToken))
      )
        closed = false;
      const writes = (target: ts.Node): boolean => {
        const value = unwrap(target);
        if (ts.isIdentifier(value))
          return modules.resolveReference(value, module!)?.declaration === declaration;
        if (ts.isArrayLiteralExpression(value)) return value.elements.some(writes);
        if (ts.isObjectLiteralExpression(value))
          return value.properties.some((property) =>
            ts.isShorthandPropertyAssignment(property)
              ? writes(property.name)
              : ts.isPropertyAssignment(property)
                ? writes(property.initializer)
                : ts.isSpreadAssignment(property) && writes(property.expression)
          );
        if (ts.isSpreadElement(value)) return writes(value.expression);
        if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken)
          return writes(value.left);
        return false;
      };
      const visit = (node: ts.Node): void => {
        if (!closed || ts.isTypeNode(node)) return;
        if (
          ts.isWithStatement(node) ||
          (ts.isCallExpression(node) &&
            ts.isIdentifier(unwrap(node.expression)) &&
            (unwrap(node.expression) as ts.Identifier).text === 'eval') ||
          (ts.isBinaryExpression(node) &&
            node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
            writes(node.left)) ||
          ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
            (node.operator === ts.SyntaxKind.PlusPlusToken ||
              node.operator === ts.SyntaxKind.MinusMinusToken) &&
            writes(node.operand)) ||
          ((ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
            !ts.isVariableDeclarationList(node.initializer) &&
            writes(node.initializer))
        ) {
          closed = false;
          return;
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      loops.set(loop, closed);
    }
    return closed ? closedRuleScalarValue(row, null, () => null) : null;
  };
}

/** Resolve only passive scalar expressions with an immutable lexical binding.
 * A captured parameter belongs to this exact invocation and lexical binding;
 * a type annotation or a same-spelled outer name cannot supply that value.
 * Unknown calls, members, coercive comparisons and writes remain unresolved. */
export function closedRuleScalarValue(
  node: ts.Node,
  summary: HookSourceSummaryContext | null | undefined,
  captured: (declaration: ts.ParameterDeclaration) => ClosedRuleScalar | null,
  iteration?: (reference: ts.Identifier) => ClosedRuleScalar | null
): ClosedRuleScalar | null {
  const read = (expression: ts.Node, active: ReadonlySet<ts.Node>): ClosedRuleScalar | null => {
    if (active.size >= 32) return null;
    const value = unwrap(expression);
    if (value.kind === ts.SyntaxKind.TrueKeyword) return { value: true };
    if (value.kind === ts.SyntaxKind.FalseKeyword) return { value: false };
    if (value.kind === ts.SyntaxKind.NullKeyword) return { value: null };
    if (ts.isStringLiteralLike(value)) return { value: value.text };
    if (ts.isNumericLiteral(value)) {
      const number = Number(value.text);
      return Number.isFinite(number) ? { value: number } : null;
    }
    if (ts.isIdentifier(value)) {
      const perIteration = iteration?.(value);
      if (perIteration) return perIteration;
      if (!summary) return null;
      const declaration = summary.resolveStableSourceBinding(value);
      if (!declaration || !ts.isIdentifier(declaration.name) || active.has(declaration))
        return null;
      if (ts.isParameter(declaration))
        return canKeepOmittedParameter(declaration, summary) ? captured(declaration) : null;
      // Imported or not-yet-initialized bindings need an execution-order proof.
      // This slice only follows earlier const initializers in the same source.
      if (
        declaration.getSourceFile() !== value.getSourceFile() ||
        declaration.end >= value.getStart()
      )
        return null;
      const next = new Set(active).add(declaration);
      if (declaration.initializer) return read(declaration.initializer, next);
      // Loop induction bindings need their own identity/write proof. Do not
      // turn an initializer-free declaration into a stable scalar here.
      return null;
    }
    if (ts.isPrefixUnaryExpression(value)) {
      const operand = read(value.operand, active);
      if (!operand) return null;
      if (value.operator === ts.SyntaxKind.ExclamationToken) return { value: !operand.value };
      if (typeof operand.value !== 'number') return null;
      if (value.operator === ts.SyntaxKind.MinusToken) return { value: -operand.value };
      if (value.operator === ts.SyntaxKind.PlusToken) return operand;
      return null;
    }
    if (ts.isConditionalExpression(value)) {
      const condition = read(value.condition, active);
      return condition ? read(condition.value ? value.whenTrue : value.whenFalse, active) : null;
    }
    if (!ts.isBinaryExpression(value)) return null;
    const left = read(value.left, active);
    if (!left) return null;
    const operator = value.operatorToken.kind;
    if (operator === ts.SyntaxKind.AmpersandAmpersandToken)
      return left.value ? read(value.right, active) : left;
    if (operator === ts.SyntaxKind.BarBarToken)
      return left.value ? left : read(value.right, active);
    if (operator === ts.SyntaxKind.QuestionQuestionToken)
      return left.value === null || left.value === undefined ? read(value.right, active) : left;
    if (
      operator !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
      operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken
    )
      return null;
    const right = read(value.right, active);
    if (!right) return null;
    return {
      value:
        operator === ts.SyntaxKind.EqualsEqualsEqualsToken
          ? left.value === right.value
          : left.value !== right.value,
    };
  };
  return read(node, new Set());
}
