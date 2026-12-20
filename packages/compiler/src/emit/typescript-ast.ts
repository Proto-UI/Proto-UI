/** TypeScript's own syntax nodes and printer. No source-unit template or private target AST. */
import ts from 'typescript';
import {
  bitsToNumber,
  numberBits,
  type BinOp,
  type Expr,
  type LiteralValue,
  type ValueType,
} from '../ir.ts';

export const factory = ts.factory;
const f = factory;
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
const scanner = ts.createScanner(ts.ScriptTarget.Latest, true);
const empty = f.createSourceFile(
  [],
  f.createToken(ts.SyntaxKind.EndOfFileToken),
  ts.NodeFlags.None
);

export function sourceFile(statements: readonly ts.Statement[], fileName: string): ts.SourceFile {
  const file = f.createSourceFile(
    statements,
    f.createToken(ts.SyntaxKind.EndOfFileToken),
    ts.NodeFlags.None
  );
  file.fileName = fileName;
  return file;
}
export const printFile = (file: ts.SourceFile): string => printer.printFile(file);
export const printNode = (node: ts.Node): string =>
  printer.printNode(ts.EmitHint.Unspecified, node, empty);
export const identifier = (name: string): ts.Identifier => f.createIdentifier(name);
export const call = (fn: ts.Expression, args: readonly ts.Expression[] = []): ts.CallExpression =>
  f.createCallExpression(fn, undefined, args);
export const member = (object: ts.Expression, name: string): ts.Expression =>
  /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
    ? f.createPropertyAccessExpression(object, name)
    : f.createElementAccessExpression(object, f.createStringLiteral(name));
export const propertyName = (name: string): ts.PropertyName =>
  name === '__proto__'
    ? f.createComputedPropertyName(f.createStringLiteral(name))
    : /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)
      ? identifier(name)
      : f.createStringLiteral(name);
export const property = (name: string, value: ts.Expression): ts.PropertyAssignment =>
  f.createPropertyAssignment(propertyName(name), value);
export const readonlyField = (name: string, type: ts.TypeNode): ts.PropertySignature =>
  f.createPropertySignature(
    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
    propertyName(name),
    undefined,
    type
  );
export const textType = (value: string): ts.LiteralTypeNode =>
  f.createLiteralTypeNode(f.createStringLiteral(value));
export const readonlyArray = (element: ts.TypeNode): ts.TypeOperatorNode =>
  f.createTypeOperatorNode(ts.SyntaxKind.ReadonlyKeyword, f.createArrayTypeNode(element));

export function scalarType(value: ValueType): ts.TypeNode {
  switch (value) {
    case 'bool':
      return f.createKeywordTypeNode(ts.SyntaxKind.BooleanKeyword);
    case 'number':
      return f.createKeywordTypeNode(ts.SyntaxKind.NumberKeyword);
    case 'text':
      return f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
    case 'unit':
      return f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);
    case 'tokens':
      return readonlyArray(scalarType('text'));
    default:
      throw new TypeError(`Expected a scalar type, received ${value}.`);
  }
}

const freeze = (value: ts.Expression) => call(member(identifier('Object'), 'freeze'), [value]);

export function literalNode(value: LiteralValue): ts.Expression {
  if (value.kind === 'unit') return identifier('undefined');
  if (value.kind === 'bool') return value.value ? f.createTrue() : f.createFalse();
  if (value.kind === 'text') return f.createStringLiteral(value.value);
  if (value.kind === 'tokens')
    return freeze(
      f.createArrayLiteralExpression(value.values.map((v) => f.createStringLiteral(v)))
    );
  if (value.kind === 'numbers')
    return freeze(
      f.createArrayLiteralExpression(
        value.values.map((bits) => literalNode({ kind: 'number', bits }))
      )
    );
  const number = bitsToNumber(value.bits);
  if (Number.isNaN(number)) {
    if (value.bits.toLowerCase() === '7ff8000000000000') return member(identifier('Number'), 'NaN');
    const bits = f.createNewExpression(identifier('BigUint64Array'), undefined, [
      f.createArrayLiteralExpression([f.createBigIntLiteral(`0x${value.bits}n`)]),
    ]);
    const floats = f.createNewExpression(identifier('Float64Array'), undefined, [
      member(bits, 'buffer'),
    ]);
    return f.createNonNullExpression(
      f.createElementAccessExpression(floats, f.createNumericLiteral(0))
    );
  }
  if (number === Infinity) return member(identifier('Number'), 'POSITIVE_INFINITY');
  if (number === -Infinity) return member(identifier('Number'), 'NEGATIVE_INFINITY');
  return number < 0 || Object.is(number, -0)
    ? f.createPrefixUnaryExpression(
        ts.SyntaxKind.MinusToken,
        f.createNumericLiteral(Math.abs(number))
      )
    : f.createNumericLiteral(number);
}

/** Checked host metadata keeps ordinary object and array semantics. */
export function plainNode(value: unknown): ts.Expression {
  if (value === null) return f.createNull();
  if (value === undefined) return identifier('undefined');
  if (typeof value === 'string') return f.createStringLiteral(value);
  if (typeof value === 'boolean') return value ? f.createTrue() : f.createFalse();
  if (typeof value === 'number') return literalNode({ kind: 'number', bits: numberBits(value) });
  if (Array.isArray(value)) return f.createArrayLiteralExpression(value.map(plainNode));
  if (typeof value === 'object')
    return f.createObjectLiteralExpression(
      Object.entries(value).map(([key, item]) => property(key, plainNode(item)))
    );
  throw new TypeError(`Unsupported metadata literal: ${typeof value}.`);
}

const operators: Record<Exclude<BinOp, 'eq' | 'neq'>, ts.BinaryOperator> = {
  add: ts.SyntaxKind.PlusToken,
  sub: ts.SyntaxKind.MinusToken,
  mul: ts.SyntaxKind.AsteriskToken,
  div: ts.SyntaxKind.SlashToken,
  mod: ts.SyntaxKind.PercentToken,
  lt: ts.SyntaxKind.LessThanToken,
  lte: ts.SyntaxKind.LessThanEqualsToken,
  gt: ts.SyntaxKind.GreaterThanToken,
  gte: ts.SyntaxKind.GreaterThanEqualsToken,
  and: ts.SyntaxKind.AmpersandAmpersandToken,
  or: ts.SyntaxKind.BarBarToken,
  concat: ts.SyntaxKind.PlusToken,
};

// All Web targets have these operations. Each operand occurs once, in source order.
const expressions: Record<string, (args: readonly ts.Expression[]) => ts.Expression> = {
  'clock.now': () => call(member(identifier('performance'), 'now')),
  'text.contains': ([value, query]) => call(member(value!, 'includes'), [query!]),
  'text.fold': ([value]) => {
    const normalized = call(member(value!, 'normalize'), [f.createStringLiteral('NFKD')]);
    const stripped = call(member(normalized, 'replace'), [
      f.createRegularExpressionLiteral('/\\p{M}/gu'),
      f.createStringLiteral(''),
    ]);
    return call(member(stripped, 'toLowerCase'));
  },
};
export const hasTsOperation = (operation: string) => Object.hasOwn(expressions, operation);

export interface ExpressionLowering {
  reference(expr: Extract<Expr, { id: string }>): ts.Expression;
  prepared?(expr: Extract<Expr, { kind: 'prepared' }>): ts.Expression;
  invoke(fn: string, args: readonly ts.Expression[]): ts.Expression;
  equal(
    expr: Extract<Expr, { kind: 'bin' }>,
    left: ts.Expression,
    right: ts.Expression
  ): ts.Expression;
  capability?(
    expr: Extract<Expr, { kind: 'capOp' }>,
    args: readonly ts.Expression[]
  ): ts.Expression;
  tagged(expr: Extract<Expr, { kind: 'tagged' }>): { discriminant: string; presence: boolean };
}

/** One lowering for operators, values and precedence, shared by direct AST and transitional shells. */
export function lowerExpression(expr: Expr, ops: ExpressionLowering): ts.Expression {
  const lower = (value: Expr) => lowerExpression(value, ops);
  switch (expr.kind) {
    case 'lit':
      return literalNode(expr.value);
    case 'ref':
    case 'prop':
    case 'state':
    case 'capture':
    case 'context':
    case 'derived':
      return ops.reference(expr);
    case 'prepared':
      if (!ops.prepared) throw new TypeError('Prepared operand has no guarded effect scope.');
      return ops.prepared(expr);
    case 'unary':
      return f.createPrefixUnaryExpression(
        expr.op === 'not' ? ts.SyntaxKind.ExclamationToken : ts.SyntaxKind.MinusToken,
        lower(expr.value)
      );
    case 'field':
      return member(lower(expr.value), expr.field);
    case 'tag':
      return member(lower(expr.value), expr.discriminant ?? 'kind');
    case 'hasValue':
      return f.createBinaryExpression(
        member(lower(expr.value), 'kind'),
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        f.createStringLiteral('present')
      );
    case 'record':
      return freeze(
        f.createObjectLiteralExpression(
          expr.fields.map((field) => property(field.name, lower(field.value)))
        )
      );
    case 'tagged': {
      const shape = ops.tagged(expr);
      const tag = property(
        shape.discriminant,
        f.createAsExpression(f.createStringLiteral(expr.tag), f.createTypeReferenceNode('const'))
      );
      const fields = shape.presence
        ? expr.tag === 'omitted'
          ? []
          : [property('value', lower(expr.payload))]
        : expr.payload.kind === 'record'
          ? expr.payload.fields.map((field) => property(field.name, lower(field.value)))
          : [f.createSpreadAssignment(lower(expr.payload))];
      return freeze(f.createObjectLiteralExpression([tag, ...fields]));
    }
    case 'list':
      return freeze(f.createArrayLiteralExpression(expr.items.map(lower)));
    case 'cond':
      return f.createConditionalExpression(
        lower(expr.test),
        undefined,
        lower(expr.then),
        undefined,
        lower(expr.else)
      );
    case 'call':
      return ops.invoke(expr.fn, expr.args.map(lower));
    case 'bin': {
      const left = lower(expr.left),
        right = lower(expr.right);
      if (expr.op === 'eq' || expr.op === 'neq') {
        const equal = ops.equal(expr, left, right);
        return expr.op === 'neq'
          ? f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, equal)
          : equal;
      }
      return f.createBinaryExpression(left, operators[expr.op], right);
    }
    case 'capOp': {
      const args = expr.args.map(lower),
        operation = expressions[`${expr.cap}.${expr.op}`];
      if (operation) return operation(args);
      if (ops.capability) return ops.capability(expr, args);
      throw new TypeError(`No TypeScript operation for ${expr.cap}.${expr.op}.`);
    }
  }
}

/** Bridge only an existing host leaf expression while its surrounding shell is migrated. */
export function hostExpression(text: string): ts.Expression {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/.test(text)) {
    scanner.setText(text);
    const token = scanner.scan();
    if (
      token === ts.SyntaxKind.Identifier ||
      token === ts.SyntaxKind.ThisKeyword ||
      token === ts.SyntaxKind.TrueKeyword ||
      token === ts.SyntaxKind.FalseKeyword ||
      token === ts.SyntaxKind.NullKeyword
    ) {
      const [head, ...tail] = text.split('.');
      const first =
        head === 'this'
          ? f.createThis()
          : head === 'true'
            ? f.createTrue()
            : head === 'false'
              ? f.createFalse()
              : head === 'null'
                ? f.createNull()
                : identifier(head!);
      return tail.reduce<ts.Expression>((base, name) => member(base, name), first);
    }
  }
  const file = ts.createSourceFile(
    'host-expression.ts',
    `const value = (${text});`,
    ts.ScriptTarget.Latest,
    true
  );
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
    .parseDiagnostics;
  const declaration = file.statements[0];
  if (
    diagnostics.length ||
    file.statements.length !== 1 ||
    !declaration ||
    !ts.isVariableStatement(declaration)
  )
    throw new TypeError(`Invalid target expression: ${text}`);
  const value = declaration.declarationList.declarations[0]?.initializer;
  if (!value || !ts.isParenthesizedExpression(value))
    throw new TypeError('Missing target expression.');
  return detachedNode(value.expression);
}

function detachedNode<T extends ts.Node>(node: T): T {
  const visit = (child: ts.Node): void => {
    ts.setTextRange(child, { pos: -1, end: -1 });
    ts.forEachChild(child, visit);
  };
  visit(node);
  return node;
}

/** Transitional bridge for isolated host-local statements, not authored control flow or modules. */
export function hostStatements(text: string): readonly ts.Statement[] {
  const file = ts.createSourceFile('host-statements.ts', text, ts.ScriptTarget.Latest, true);
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
    .parseDiagnostics;
  if (diagnostics.length) throw new TypeError(`Invalid host statements: ${text}`);
  return file.statements.map(detachedNode);
}

/** Host-declared type spelling (generic SDK types, not Proto behavior). */
export function hostType(text: string): ts.TypeNode {
  const file = ts.createSourceFile(
    'host-type.ts',
    `type T = ${text};`,
    ts.ScriptTarget.Latest,
    true
  );
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
    .parseDiagnostics;
  const decl = file.statements[0];
  if (
    diagnostics.length ||
    file.statements.length !== 1 ||
    !decl ||
    !ts.isTypeAliasDeclaration(decl)
  )
    throw new TypeError(`Invalid host type: ${text}`);
  return detachedNode(decl.type);
}

/** Shells interpolate an atomic expression until they too own TypeScript nodes. */
export function printExpression(node: ts.Expression): string {
  const atomic =
    ts.isIdentifier(node) ||
    ts.isLiteralExpression(node) ||
    ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node) ||
    ts.isCallExpression(node) ||
    ts.isNonNullExpression(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword;
  return printer.printNode(
    ts.EmitHint.Expression,
    atomic ? node : f.createParenthesizedExpression(node),
    empty
  );
}
