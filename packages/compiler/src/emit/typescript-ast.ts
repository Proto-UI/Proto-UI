/** TypeScript's own syntax nodes and printer. No source-unit template or private target AST. */
import ts from 'typescript';
import {
  bitsToNumber,
  numberBits,
  type BinOp,
  type Expr,
  type LiteralValue,
  type SourceSpan,
  type ValueType,
} from '../ir.ts';
import {
  buildEmittedArtifact,
  type EmittedArtifact,
  type GeneratedSpanMark,
  type NodeOrigin,
  type SourceMapEmitOptions,
} from '../source-map.ts';

const nodeOrigins = new WeakMap<ts.Node, NodeOrigin>();

/** Attach an authored SourceSpan provenance record to an emitted TypeScript AST node. */
export function withOrigin<T extends ts.Node>(
  node: T,
  source: SourceSpan | undefined,
  name?: string
): T {
  if (source && !nodeOrigins.has(node)) {
    nodeOrigins.set(node, name ? { source, name } : { source });
  }
  return node;
}

/** Attach an authored SourceSpan to every node in `nodes` that does not already carry one. */
export function withOriginAll<T extends ts.Node>(
  nodes: readonly T[],
  source: SourceSpan | undefined,
  name?: string
): readonly T[] {
  if (source) {
    for (const node of nodes) withOrigin(node, source, name);
  }
  return nodes;
}

export function getOrigin(node: ts.Node): NodeOrigin | undefined {
  return nodeOrigins.get(node);
}

const isIdentifierStart = (unit: number): boolean =>
  (unit >= 97 && unit <= 122) || (unit >= 65 && unit <= 90) || unit === 95 || unit === 36;
const isIdentifierPart = (unit: number): boolean =>
  isIdentifierStart(unit) || (unit >= 48 && unit <= 57);

/**
 * `/^[A-Za-z_$][A-Za-z0-9_$]*$/` without the regexp engine. Every emitted member access,
 * property name and allocated identifier runs this test, so the scan replaces a per-call
 * match on the emit hot path. `IDENT_RE` stays the exported spelling for cold callers.
 */
export function isIdentifierText(name: string): boolean {
  const length = name.length;
  if (length === 0 || !isIdentifierStart(name.charCodeAt(0))) return false;
  for (let index = 1; index < length; index++) {
    if (!isIdentifierPart(name.charCodeAt(index))) return false;
  }
  return true;
}

export const factory = ts.factory;
const f = factory;

/** Whether a finished node reads `name`. A property name is no read, and a nested function that
 * takes a parameter of that name reads its own. */
export function readsName(name: string, node: ts.Node): boolean {
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text === name;
  const declares = (child: ts.Node | undefined) =>
    child !== undefined && ts.isIdentifier(child) && child.text === name;
  if (ts.isFunctionLike(node) && node.parameters.some((item) => declares(item.name))) return false;
  const { name: own, propertyName: key } = node as {
    name?: ts.Node;
    propertyName?: ts.Node;
  };
  // `this.#field` names what it reads; every other private name is a declaration.
  const label =
    ts.isShorthandPropertyAssignment(node) || own?.kind === ts.SyntaxKind.ComputedPropertyName
      ? undefined
      : ts.isPropertyAccessExpression(node) && ts.isPrivateIdentifier(node.name)
        ? undefined
        : ts.isQualifiedName(node)
          ? node.right
          : own;
  return (
    ts.forEachChild(
      node,
      (child) => (child !== label && child !== key && readsName(name, child)) || undefined
    ) ?? false
  );
}
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
// Plain output never carries trivia: the emitter's comment pipeline is pure overhead there.
// Only the synthetic-comment paths (source-map directive and marks, test inspection) keep `printer`.
const plainPrinter = ts.createPrinter({
  newLine: ts.NewLineKind.LineFeed,
  removeComments: true,
});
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
export const printFile = (file: ts.SourceFile): string => plainPrinter.printFile(file);

/** Print `//` lines on their own. `printFile` drops comments, so a file header goes through here. */
export function printLineComments(lines: readonly string[]): string {
  const anchor = f.createNotEmittedStatement(f.createEmptyStatement());
  for (const line of lines)
    ts.addSyntheticLeadingComment(anchor, ts.SyntaxKind.SingleLineCommentTrivia, line, true);
  return printer.printFile(sourceFile([anchor], 'comments.ts'));
}

/** Print a separate directive so the mapped program stays byte-for-byte unchanged. */
export const printSourceMapDirective = (url: string): string =>
  printLineComments([`# sourceMappingURL=${url}`]);

/**
 * Print a synthetic TypeScript SourceFile and emit a standard Source Map v3
 * plus structured authored-origin table without mutating default `printFile` output.
 */
export function printFileWithSourceMap(
  file: ts.SourceFile,
  options: SourceMapEmitOptions = {}
): EmittedArtifact {
  // The plain printer owns `code` so a mapped program stays byte-for-byte equal to `printFile`.
  const code = plainPrinter.printFile(file);
  const tagged: {
    node: ts.Node;
    origin: NodeOrigin;
    prev: ts.SynthesizedComment[] | undefined;
  }[] = [];
  // Plain output drops trivia, so the marked print drops it too or it would drift from `code`.
  const trivia: {
    node: ts.Node;
    leading: ts.SynthesizedComment[] | undefined;
    trailing: ts.SynthesizedComment[] | undefined;
  }[] = [];
  const seen = new Set<ts.Node>();
  const walk = (node: ts.Node): void => {
    // A shared subtree is tagged once. The printer emits its marks at every use.
    if (seen.has(node)) return;
    seen.add(node);
    const origin = nodeOrigins.get(node);
    const leading = ts.getSyntheticLeadingComments(node);
    const trailing = ts.getSyntheticTrailingComments(node);
    if (origin) tagged.push({ node, origin, prev: leading });
    if (leading?.length || trailing?.length) trivia.push({ node, leading, trailing });
    ts.forEachChild(node, walk);
  };
  walk(file);

  if (!tagged.length) {
    return buildEmittedArtifact(code, [], {
      file: options.file ?? file.fileName,
      sources: options.sources,
    });
  }

  let prefix = '__PUI_SM_';
  while (code.includes(prefix)) prefix += '_';

  let marked: string;
  try {
    for (const entry of trivia) {
      ts.setSyntheticLeadingComments(entry.node, undefined);
      ts.setSyntheticTrailingComments(entry.node, undefined);
    }
    for (let i = 0; i < tagged.length; i++) {
      const entry = tagged[i]!;
      const comment: ts.SynthesizedComment = {
        kind: ts.SyntaxKind.MultiLineCommentTrivia,
        text: `${prefix}${i}__`,
        pos: -1,
        end: -1,
        hasTrailingNewLine: false,
      };
      ts.setSyntheticLeadingComments(entry.node, [comment]);
    }
    marked = printer.printFile(file);
  } finally {
    for (const entry of trivia) {
      ts.setSyntheticLeadingComments(entry.node, entry.leading);
      ts.setSyntheticTrailingComments(entry.node, entry.trailing);
    }
    for (const entry of tagged) {
      ts.setSyntheticLeadingComments(entry.node, entry.prev);
    }
  }

  const pattern = new RegExp(`/\\*${prefix}(\\d+)__\\*/ `, 'g');
  const marks: GeneratedSpanMark[] = [];
  let line = 0;
  let column = 0;
  let markedIndex = 0;
  let codeIndex = 0;
  const rejectDrift = (): never => {
    throw new Error(
      `Source map printer drift detected while printing ${options.file ?? file.fileName}.`
    );
  };

  // Compare every unmarked UTF-16 code unit to the plain output as we track positions.
  for (;;) {
    const match = pattern.exec(marked);
    const end = match?.index ?? marked.length;
    while (markedIndex < end) {
      const unit = marked.charCodeAt(markedIndex++);
      if (unit !== code.charCodeAt(codeIndex++)) rejectDrift();
      if (unit === 10 /* \n */) {
        line++;
        column = 0;
      } else {
        column++;
      }
    }
    if (!match) break;
    markedIndex = pattern.lastIndex;
    const idx = Number(match[1]!);
    const entry = tagged[idx];
    if (entry) {
      marks.push({
        generatedLine: line,
        generatedColumn: column,
        source: entry.origin.source,
        ...(entry.origin.name ? { name: entry.origin.name } : {}),
      });
    }
  }
  if (codeIndex !== code.length) rejectDrift();

  return buildEmittedArtifact(code, marks, {
    file: options.file ?? file.fileName,
    sources: options.sources,
  });
}
export const printNode = (node: ts.Node): string =>
  plainPrinter.printNode(ts.EmitHint.Unspecified, node, empty);
export const identifier = (name: string): ts.Identifier => f.createIdentifier(name);
export const call = (fn: ts.Expression, args: readonly ts.Expression[] = []): ts.CallExpression =>
  f.createCallExpression(fn, undefined, args);
export const member = (object: ts.Expression, name: string): ts.Expression =>
  isIdentifierText(name)
    ? f.createPropertyAccessExpression(object, name)
    : f.createElementAccessExpression(object, f.createStringLiteral(name));
export const propertyName = (name: string): ts.PropertyName =>
  name === '__proto__'
    ? f.createComputedPropertyName(f.createStringLiteral(name))
    : isIdentifierText(name)
      ? identifier(name)
      : f.createStringLiteral(name);
export const property = (name: string, value: ts.Expression): ts.PropertyAssignment =>
  f.createPropertyAssignment(propertyName(name), value);
/** Moves `--*` attributes into the style object, for a host that takes one. */
export function withStyleVariables(
  attributes: readonly [string, ts.Expression][]
): readonly [string, ts.Expression][] {
  const variables = attributes.filter(([name]) => name.startsWith('--'));
  if (!variables.length) return attributes;
  const style = attributes.find(([name]) => name === 'style');
  return [
    ...attributes.filter((attribute) => attribute !== style && !variables.includes(attribute)),
    [
      'style',
      f.createObjectLiteralExpression(
        [
          ...(style ? [f.createSpreadAssignment(style[1])] : []),
          ...variables.map(([name, value]) => property(name, value)),
        ],
        true
      ),
    ],
  ];
}
export const readonlyField = (
  name: string,
  type: ts.TypeNode,
  optional = false
): ts.PropertySignature =>
  f.createPropertySignature(
    [f.createModifier(ts.SyntaxKind.ReadonlyKeyword)],
    propertyName(name),
    optional ? f.createToken(ts.SyntaxKind.QuestionToken) : undefined,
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

/** Constant data of a capability as the object that a support class takes. */
export function dataNode(value: unknown): ts.Expression {
  if (typeof value === 'string') return f.createStringLiteral(value);
  if (typeof value === 'boolean') return value ? f.createTrue() : f.createFalse();
  if (typeof value === 'number')
    return value < 0
      ? f.createPrefixUnaryExpression(ts.SyntaxKind.MinusToken, f.createNumericLiteral(-value))
      : f.createNumericLiteral(value);
  if (Array.isArray(value)) return f.createArrayLiteralExpression(value.map(dataNode));
  if (value === null || typeof value !== 'object')
    throw new TypeError('Capability data must be constant.');
  return f.createObjectLiteralExpression(
    Object.entries(value).map(([name, entry]) => property(name, dataNode(entry)))
  );
}

export function literalNode(value: LiteralValue): ts.Expression {
  if (value.kind === 'unit') return identifier('undefined');
  if (value.kind === 'bool') return value.value ? f.createTrue() : f.createFalse();
  if (value.kind === 'text') return f.createStringLiteral(value.value);
  if (value.kind === 'tokens' || value.kind === 'texts')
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

const filterTextList =
  (keep: boolean) =>
  ([values, other]: readonly ts.Expression[]) => {
    const parameter = (name: string) =>
      f.createParameterDeclaration(
        undefined,
        undefined,
        f.createIdentifier(name),
        undefined,
        readonlyArray(scalarType('text'))
      );
    const includes = call(member(identifier('__other'), 'includes'), [f.createIdentifier('entry')]);
    const test = keep
      ? includes
      : f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, includes);
    const body = call(member(identifier('__values'), 'filter'), [
      f.createArrowFunction(
        undefined,
        undefined,
        [
          f.createParameterDeclaration(
            undefined,
            undefined,
            f.createIdentifier('entry'),
            undefined,
            undefined
          ),
        ],
        undefined,
        f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
        test
      ),
    ]);
    return call(
      f.createParenthesizedExpression(
        f.createArrowFunction(
          undefined,
          undefined,
          [parameter('__values'), parameter('__other')],
          undefined,
          f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
          body
        )
      ),
      [values!, other!]
    );
  };

function formatCivilDate(args: readonly ts.Expression[]): ts.Expression {
  const civil = identifier('civil');
  const instant = identifier('instant');
  const locale = identifier('locale');
  const options = identifier('options');
  const time = f.createNewExpression(identifier('Date'), undefined, [
    f.createAdd(civil, f.createStringLiteral('T00:00:00.000Z')),
  ]);
  const invalid = (condition: ts.Expression) =>
    f.createIfStatement(condition, f.createReturnStatement(f.createStringLiteral('')));
  const format = (language: ts.Expression) => {
    const config = f.createObjectLiteralExpression([
      f.createSpreadAssignment(options),
      property('timeZone', f.createStringLiteral('UTC')),
    ]);
    const formatter = f.createNewExpression(
      member(identifier('Intl'), 'DateTimeFormat'),
      undefined,
      [language, config]
    );
    return f.createBlock([f.createReturnStatement(call(member(formatter, 'format'), [instant]))]);
  };
  const body = f.createBlock(
    [
      invalid(
        f.createLogicalNot(
          call(member(f.createRegularExpressionLiteral('/^\\d{4}-\\d{2}-\\d{2}$/'), 'test'), [
            civil,
          ])
        )
      ),
      f.createVariableStatement(
        undefined,
        f.createVariableDeclarationList(
          [f.createVariableDeclaration(instant, undefined, undefined, time)],
          ts.NodeFlags.Const
        )
      ),
      invalid(
        f.createLogicalOr(
          call(member(identifier('Number'), 'isNaN'), [call(member(instant, 'getTime'))]),
          f.createLogicalNot(
            call(member(call(member(instant, 'toISOString')), 'startsWith'), [civil])
          )
        )
      ),
      f.createTryStatement(
        format(locale),
        f.createCatchClause(undefined, format(f.createStringLiteral('en-US'))),
        undefined
      ),
    ],
    true
  );
  const param = (name: ts.Identifier, type: ts.TypeNode) =>
    f.createParameterDeclaration(undefined, undefined, name, undefined, type);
  const fn = f.createArrowFunction(
    undefined,
    undefined,
    [
      param(civil, scalarType('text')),
      param(locale, scalarType('text')),
      param(options, f.createKeywordTypeNode(ts.SyntaxKind.ObjectKeyword)),
    ],
    undefined,
    f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
    body
  );
  return call(f.createParenthesizedExpression(fn), args);
}

// All Web targets have these operations. Each operand occurs once, in source order.
const expressions: Record<string, (args: readonly ts.Expression[]) => ts.Expression> = {
  'date.format': formatCivilDate,
  'value.null': () => f.createNull(),
  'data.none': () => f.createNull(),
  'data.of': ([value]) => value!,
  'value.coalesce': ([value, fallback]) =>
    f.createBinaryExpression(value!, ts.SyntaxKind.QuestionQuestionToken, fallback!),
  'clock.now': () => call(member(identifier('performance'), 'now')),
  'data.accepted': ([value]) => f.createStrictInequality(value!, identifier('undefined')),
  'text.contains': ([value, query]) => call(member(value!, 'includes'), [query!]),
  'text.utf16Length': ([value]) => member(value!, 'length'),
  'text.trim': ([value]) => call(member(value!, 'trim')),
  'text.keep': ([value, characters]) =>
    call(
      member(
        call(member(call(member(identifier('Array'), 'from'), [value!]), 'filter'), [
          f.createArrowFunction(
            undefined,
            undefined,
            [
              f.createParameterDeclaration(
                undefined,
                undefined,
                f.createIdentifier('character'),
                undefined,
                undefined
              ),
            ],
            undefined,
            f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
            call(member(characters!, 'includes'), [f.createIdentifier('character')])
          ),
        ]),
        'join'
      ),
      [f.createStringLiteral('')]
    ),
  'text.sliceUtf16': ([value, start, end]) =>
    call(member(call(member(value!, 'slice'), [start!, end!]), 'replace'), [
      f.createRegularExpressionLiteral('/[\\uD800-\\uDFFF]/gu'),
      f.createStringLiteral('\uFFFD'),
    ]),
  'text.lowercase': ([value]) => call(member(value!, 'toLowerCase')),
  'text.fold': ([value]) => {
    const normalized = call(member(value!, 'normalize'), [f.createStringLiteral('NFKD')]);
    const stripped = call(member(normalized, 'replace'), [
      f.createRegularExpressionLiteral('/\\p{M}/gu'),
      f.createStringLiteral(''),
    ]);
    return call(member(stripped, 'toLowerCase'));
  },
  'text.fromNumber': ([value]) => call(identifier('String'), [value!]),
  'list.contains': ([values, item]) => call(member(values!, 'includes'), [item!]),
  'list.copy': ([values]) => f.createArrayLiteralExpression([f.createSpreadElement(values!)]),
  'list.unique': ([values]) =>
    call(member(identifier('Array'), 'from'), [
      f.createNewExpression(identifier('Set'), undefined, [values!]),
    ]),
  'list.without': ([values, item]) =>
    call(
      f.createParenthesizedExpression(
        f.createArrowFunction(
          undefined,
          undefined,
          [
            f.createParameterDeclaration(
              undefined,
              undefined,
              f.createIdentifier('__values'),
              undefined,
              readonlyArray(scalarType('text'))
            ),
            f.createParameterDeclaration(
              undefined,
              undefined,
              f.createIdentifier('__item'),
              undefined,
              scalarType('text')
            ),
          ],
          undefined,
          f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
          call(member(identifier('__values'), 'filter'), [
            f.createArrowFunction(
              undefined,
              undefined,
              [
                f.createParameterDeclaration(
                  undefined,
                  undefined,
                  f.createIdentifier('entry'),
                  undefined,
                  undefined
                ),
              ],
              undefined,
              f.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
              f.createBinaryExpression(
                f.createIdentifier('entry'),
                ts.SyntaxKind.ExclamationEqualsEqualsToken,
                identifier('__item')
              )
            ),
          ])
        )
      ),
      [values!, item!]
    ),
  'list.append': ([values, item]) =>
    f.createArrayLiteralExpression([f.createSpreadElement(values!), item!]),
  'list.take': ([values, count]) =>
    call(member(values!, 'slice'), [
      f.createNumericLiteral(0),
      call(member(identifier('Math'), 'max'), [
        f.createNumericLiteral(0),
        call(member(identifier('Math'), 'trunc'), [count!]),
      ]),
    ]),
  'list.length': ([values]) => member(values!, 'length'),
  'list.concat': ([left, right]) =>
    f.createArrayLiteralExpression([f.createSpreadElement(left!), f.createSpreadElement(right!)]),
  'list.retain': filterTextList(true),
  'list.withoutAll': filterTextList(false),
  'list.join': ([values, separator]) => call(member(values!, 'join'), [separator!]),
  'list.indexOf': ([values, item]) => call(member(values!, 'indexOf'), [item!]),
};
/** Operations that call a function of `support/values`. */
export const OPERATION_SUPPORT: Readonly<Record<string, string>> = {
  'data.isEmpty': 'isEmptyPlain',
  'data.textLength': 'plainTextLength',
  'number.format': 'formatNumber',
  'number.parse': 'parseNumber',
  'number.canFormat': 'canFormatNumber',
  'list.at': 'listAt',
  'list.with': 'listWith',
  'list.withoutAt': 'listWithoutAt',
  'list.sum': 'listSum',
  'list.children': 'listChildren',
  'list.ancestors': 'listAncestors',
  'list.preorder': 'listPreorder',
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
      if (expr.op === 'not' && expr.value.kind === 'hasValue' && expr.value.nullable)
        return f.createStrictEquality(lower(expr.value.value), f.createNull());
      return f.createPrefixUnaryExpression(
        expr.op === 'not' ? ts.SyntaxKind.ExclamationToken : ts.SyntaxKind.MinusToken,
        lower(expr.value)
      );
    case 'field':
      if (expr.nullable) return f.createNonNullExpression(lower(expr.value));
      return member(lower(expr.value), expr.field);
    case 'tag':
      return member(lower(expr.value), expr.discriminant ?? 'kind');
    case 'hasValue':
      if (expr.nullable) return f.createStrictInequality(lower(expr.value), f.createNull());
      return f.createBinaryExpression(
        member(lower(expr.value), 'kind'),
        ts.SyntaxKind.EqualsEqualsEqualsToken,
        f.createStringLiteral('present')
      );
    case 'record':
      return freeze(
        f.createObjectLiteralExpression(
          expr.fields.map((field) => {
            const value = lower(field.value);
            const entry = property(field.name, value);
            return field.omitAbsent
              ? f.createSpreadAssignment(
                  f.createConditionalExpression(
                    f.createStrictEquality(value, identifier('undefined')),
                    undefined,
                    f.createObjectLiteralExpression([]),
                    undefined,
                    f.createObjectLiteralExpression([entry])
                  )
                )
              : entry;
          })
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
        if (expr.op !== 'neq') return equal;
        if (
          ts.isBinaryExpression(equal) &&
          equal.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
        )
          return f.createStrictInequality(equal.left, equal.right);
        if (ts.isPrefixUnaryExpression(equal)) return equal.operand;
        return f.createPrefixUnaryExpression(ts.SyntaxKind.ExclamationToken, equal);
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

/** Print an atomic expression node for unit-test inspection. */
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
