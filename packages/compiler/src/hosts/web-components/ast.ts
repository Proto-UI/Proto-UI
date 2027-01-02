/** Pure TypeScript AST builders, constants, and host-root observation helpers for Web Components. */
import ts from 'typescript';
import { call, factory as f, identifier as id, member } from '../../emit/typescript-ast.ts';
import { tsBlock as block, tsParam as param } from '../../emit/typescript-flow.ts';

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Every identifier the generated shell leaves unbound. Module names may not shadow one. */
export const WEB_COMPONENT_GLOBALS = [
  'HTMLElement',
  'CustomEvent',
  'Object',
  'Partial',
  'CSSStyleDeclaration',
  'Parameters',
  'ReturnType',
  'Element',
  'SVGElement',
  'queueMicrotask',
  'String',
  'undefined',
  'globalThis',
];

/** Attributes whose value can be undefined at run time, which removes them. */
export const WITHDRAWABLE: ReadonlySet<string> = new Set([
  'id',
  'aria-rowcount',
  'aria-colcount',
  'aria-rowindex',
  'aria-colindex',
  'aria-rowspan',
  'aria-colspan',
  'aria-level',
  'aria-posinset',
  'aria-setsize',
  'aria-valuemin',
  'aria-valuemax',
  'aria-valuenow',
  'aria-valuetext',
  'aria-orientation',
]);

/** Withdrawn the same way, unless the author wrote a literal. */
export const NAMED: ReadonlySet<string> = new Set(['role', 'aria-label']);

/** Whether a checked attribute projection may withdraw its value. */
export const mayBeAbsent = (value: ts.Expression): boolean =>
  (ts.isBinaryExpression(value) &&
    value.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
    ts.isIdentifier(value.right) &&
    value.right.text === 'undefined') ||
  (ts.isConditionalExpression(value) &&
    ts.isIdentifier(value.whenFalse) &&
    value.whenFalse.text === 'undefined');

export type Attributes = readonly [string, ts.Expression][];

export const stmt = (value: ts.Expression) => f.createExpressionStatement(value);

export const assign = (place: ts.Expression, value: ts.Expression) =>
  stmt(f.createAssignment(place, value));

export const arrow = (statements: readonly ts.Statement[]) =>
  f.createArrowFunction(undefined, undefined, [], undefined, undefined, block(statements));

export const priv = (name: string) =>
  f.createPropertyAccessExpression(f.createThis(), f.createPrivateIdentifier(name));

export const leave = (condition: ts.Expression) =>
  f.createIfStatement(condition, f.createReturnStatement());

export const either = (left: ts.Expression, right: ts.Expression) =>
  f.createBinaryExpression(left, ts.SyntaxKind.BarBarToken, right);

export const microtask = (statements: readonly ts.Statement[]) =>
  stmt(call(id('queueMicrotask'), [arrow(statements)]));

export const voidType = () => f.createKeywordTypeNode(ts.SyntaxKind.VoidKeyword);

export const typeRef = (name: string | ts.EntityName, args?: readonly ts.TypeNode[]) =>
  f.createTypeReferenceNode(name, args);

export const global = (name: string, args?: readonly ts.TypeNode[]) =>
  typeRef(f.createQualifiedName(id('globalThis'), name), args);

export const optional = (type: ts.TypeNode) =>
  f.createUnionTypeNode([type, f.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword)]);

export const readonly = [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)];

export const thunk = () => f.createFunctionTypeNode(undefined, [], voidType());

export const optionalThunk = () => optional(f.createParenthesizedType(thunk()));

export const bindType = () =>
  f.createFunctionTypeNode(
    undefined,
    [
      param(
        'root',
        f.createUnionTypeNode([typeRef('Element'), f.createLiteralTypeNode(f.createNull())])
      ),
    ],
    voidType()
  );

/** `target?.(...)` */
export const callIfSet = (target: ts.Expression, ...args: ts.Expression[]) =>
  f.createCallChain(target, f.createToken(ts.SyntaxKind.QuestionDotToken), undefined, args);

/** `target?.name(...)` */
export const memberIfSet = (target: ts.Expression, name: string, ...args: ts.Expression[]) =>
  f.createCallChain(
    f.createPropertyAccessChain(target, f.createToken(ts.SyntaxKind.QuestionDotToken), name),
    undefined,
    undefined,
    args
  );

/** Calls the cleanup a field or variable holds, then empties it. */
export const release = (place: ts.Expression, clear = true): ts.Statement[] => [
  stmt(callIfSet(place)),
  ...(clear ? [assign(place, id('undefined'))] : []),
];

export const elementClass = (name: string, members: readonly ts.ClassElement[]) =>
  f.createClassDeclaration(
    undefined,
    name,
    undefined,
    [
      f.createHeritageClause(ts.SyntaxKind.ExtendsKeyword, [
        f.createExpressionWithTypeArguments(id('HTMLElement'), undefined),
      ]),
    ],
    members
  );

export const method = (
  name: string,
  statements: readonly ts.Statement[],
  returnType?: ts.TypeNode
) =>
  f.createMethodDeclaration(
    undefined,
    undefined,
    name,
    undefined,
    undefined,
    [],
    returnType,
    block(statements)
  );

export const field = (name: string, type: ts.TypeNode | undefined, initializer?: ts.Expression) =>
  f.createPropertyDeclaration(
    undefined,
    f.createPrivateIdentifier(name),
    undefined,
    type,
    initializer
  );

export const viewProperty = (name: string, value: ts.Expression) =>
  f.createPropertyAssignment(name, value);

/** The public name of a handle member, whichever property name form it was given. */
export const memberName = ({ name }: ts.ObjectLiteralElementLike) =>
  ((ts.isComputedPropertyName(name!) ? name.expression : name) as ts.StringLiteral).text;

/** The element hears when a caller writes an attribute that the view writes too. */
export const observeHost = (writes: Attributes): readonly ts.ClassElement[] => {
  const names = ['class'];
  for (const [key] of writes)
    if (!['ref', 'className', 'onClick', 'tabIndex'].includes(key)) names.push(key.toLowerCase());
  const parameters = ['name', 'before', 'now'] as const;
  const text = f.createKeywordTypeNode(ts.SyntaxKind.StringKeyword);
  return [
    f.createPropertyDeclaration(
      [f.createModifier(ts.SyntaxKind.StaticKeyword)],
      'observedAttributes',
      undefined,
      undefined,
      f.createArrayLiteralExpression(names.map((name) => f.createStringLiteral(name)))
    ),
    f.createMethodDeclaration(
      undefined,
      undefined,
      'attributeChangedCallback',
      undefined,
      undefined,
      parameters.map((name) =>
        f.createParameterDeclaration(
          undefined,
          undefined,
          name,
          undefined,
          name === 'name'
            ? text
            : f.createUnionTypeNode([text, f.createLiteralTypeNode(f.createNull())])
        )
      ),
      voidType(),
      block([stmt(call(member(priv('#hostRoot'), 'changed'), parameters.map(id)))])
    ),
  ];
};
