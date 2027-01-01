/** Native TypeScript data declarations and value comparison, independent of the host. */
import ts from 'typescript';
import type { NumberConstraints, NumberListConstraints } from '@proto.ui/core/internal';
import {
  bitsToNumber,
  lookupDataType,
  type ComponentIR,
  type DataField,
  type DataRef,
  type DataType,
  type Expr,
  type ScalarType,
  type ValueType,
} from '../ir.ts';
import type { CheckedComponent } from '../passes.ts';
import { reject } from '../targets/validate.ts';
import type { NameAllocator } from './names.ts';
import {
  call,
  factory as tsFactory,
  identifier,
  member,
  printNode,
  readonlyArray,
  readonlyField,
  scalarType,
  textType,
} from './typescript-ast.ts';
import { tsBlock, tsParam } from './typescript-flow.ts';
import { lowerReadValue } from './typescript-input.ts';

export interface DataContext {
  ir: Pick<ComponentIR, 'types'>;
  dataUsage: Map<DataRef, DataUsage>;
  needSameTokens: boolean;
  sameTokensName?: string;
}

interface DataUsage {
  alias: string;
  eqName: string;
  sameName: string;
  readName: string;
  reader?: ts.FunctionDeclaration;
  used: boolean;
  eq: boolean;
  same: boolean;
}

/** `Data{i}` and its equality helper names for every data type of the unit, allocated in type order. */
export function allocDataUsage(
  ir: Pick<ComponentIR, 'types'>,
  names: NameAllocator
): Map<DataRef, DataUsage> {
  return new Map(
    ir.types.map((_, index) => {
      const alias = names.take(`Data${index}`);
      return [
        `data:${index}`,
        {
          alias,
          eqName: names.take(`equal${alias}`),
          sameName: names.take(`same${alias}`),
          readName: names.take(`read${alias}`),
          used: false,
          eq: false,
          same: false,
        },
      ] as const;
    })
  );
}

const SCALAR_TS: Record<ScalarType, string> = {
  bool: printNode(scalarType('bool')),
  number: printNode(scalarType('number')),
  text: printNode(scalarType('text')),
  unit: printNode(scalarType('unit')),
  tokens: printNode(scalarType('tokens')),
};
function isScalar(type: ValueType): type is ScalarType {
  return Object.hasOwn(SCALAR_TS, type);
}
function dataAlias(ctx: DataContext, type: DataRef): string {
  const usage = ctx.dataUsage.get(type)!;
  usage.used = true;
  return usage.alias;
}
export function emitTsType(ctx: DataContext, type: ValueType): string {
  return isScalar(type) ? SCALAR_TS[type] : dataAlias(ctx, type);
}
export function tsTypeNode(ctx: DataContext, type: ValueType): ts.TypeNode {
  return isScalar(type)
    ? scalarType(type)
    : tsFactory.createTypeReferenceNode(dataAlias(ctx, type));
}

/** The source can compare a tag as text outside its declared union. Widen only
 * that comparison, retaining narrowing for all reachable payload reads. */
export function lowerCheckedEquality(
  ctx: DataContext,
  checked: CheckedComponent,
  expr: Extract<Expr, { kind: 'bin' }>,
  left: ts.Expression,
  right: ts.Expression
): ts.Expression {
  // TypeScript rejects disjoint literal comparisons after inlining. Keep the
  // ordinary equality emission for matching literals, including signed zero.
  if (expr.left.kind === 'lit' && expr.right.kind === 'lit') {
    const a = expr.left.value;
    const b = expr.right.value;
    if (a.kind === 'number' && b.kind === 'number' && bitsToNumber(a.bits) !== bitsToNumber(b.bits))
      return f.createFalse();
    if (a.kind === 'text' && b.kind === 'text' && a.value !== b.value) return f.createFalse();
    if (a.kind === 'bool' && b.kind === 'bool' && a.value !== b.value) return f.createFalse();
  }
  const tag =
    expr.left.kind === 'tag' ? expr.left : expr.right.kind === 'tag' ? expr.right : undefined;
  const literal = tag === expr.left ? expr.right : expr.left;
  if (tag && literal.kind === 'lit' && literal.value.kind === 'text') {
    const type = lookupDataType(ctx.ir.types, checked.expressionTypes.get(tag.value)!);
    const text = literal.value.value;
    if (
      type?.kind === 'tagged'
        ? !type.cases.some((arm) => arm.tag === text)
        : type?.kind === 'presence' && text !== 'present' && text !== 'omitted'
    ) {
      if (tag === expr.left) left = f.createAsExpression(left, scalarType('text'));
      else right = f.createAsExpression(right, scalarType('text'));
    }
  }
  const operandType = expr.operandType ?? checked.expressionTypes.get(expr.left);
  // Inside a guard of the same flag TypeScript refuses a comparison with the other value.
  if (operandType === 'bool')
    for (const [side, other] of [
      [expr.right, left],
      [expr.left, right],
    ] as const)
      if (side.kind === 'lit' && side.value.kind === 'bool')
        return side.value.value ? other : tsFactory.createLogicalNot(other);
  return lowerEquality(ctx, operandType, left, right);
}

export function lowerEquality(
  ctx: DataContext,
  type: ValueType | undefined,
  left: ts.Expression,
  right: ts.Expression,
  commitSame = false
): ts.Expression {
  if (type === 'number' && commitSame)
    return call(member(identifier('Object'), 'is'), [left, right]);
  const dataType = type && lookupDataType(ctx.ir.types, type);
  if (type === 'tokens' || dataType?.kind === 'text-list') {
    ctx.needSameTokens = true;
    return call(identifier(ctx.sameTokensName ?? 'sameTokens'), [left, right]);
  }
  if (!dataType || dataType.kind === 'text-literal')
    return tsFactory.createBinaryExpression(left, ts.SyntaxKind.EqualsEqualsEqualsToken, right);
  const usage = ctx.dataUsage.get(type as DataRef)!;
  usage.used = true;
  if (commitSame) usage.same = true;
  else usage.eq = true;
  return call(identifier(commitSame ? usage.sameName : usage.eqName), [left, right]);
}

function dataTypeNode(ctx: DataContext, data: DataType): ts.TypeNode | undefined {
  const typeOf = (type: ValueType) =>
    isScalar(type) ? scalarType(type) : tsFactory.createTypeReferenceNode(dataAlias(ctx, type));
  const field = (item: DataField) => readonlyField(item.name, typeOf(item.type), item.optional);
  switch (data.kind) {
    case 'part':
    case 'parts':
      // Anatomy projections belong to the host API and have no data alias.
      return undefined;
    case 'admission':
      return tsFactory.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword);
    case 'text-list':
      return scalarType('tokens');
    case 'number-list':
      return readonlyArray(scalarType('number'));
    case 'plain':
      return tsFactory.createUnionTypeNode([
        ...(['text', 'number', 'bool', 'tokens'] as const).map(scalarType),
        readonlyArray(scalarType('number')),
        tsFactory.createLiteralTypeNode(tsFactory.createNull()),
      ]);
    case 'plain-record':
      return tsFactory.createTypeReferenceNode('Readonly', [
        tsFactory.createTypeReferenceNode('Record', [
          scalarType('text'),
          tsFactory.createUnionTypeNode([
            ...(['text', 'number', 'bool', 'tokens'] as const).map(scalarType),
            readonlyArray(scalarType('number')),
            tsFactory.createLiteralTypeNode(tsFactory.createNull()),
          ]),
        ]),
      ]);
    case 'text-literal':
      return textType(data.value);
    case 'record':
      return tsFactory.createTypeLiteralNode(data.fields.map(field));
    case 'optional':
      return tsFactory.createUnionTypeNode([
        typeOf(data.value),
        tsFactory.createKeywordTypeNode(ts.SyntaxKind.UndefinedKeyword),
      ]);
    case 'nullable':
      return tsFactory.createUnionTypeNode([
        typeOf(data.value),
        tsFactory.createLiteralTypeNode(tsFactory.createNull()),
      ]);
    case 'presence':
      return tsFactory.createUnionTypeNode([
        tsFactory.createTypeLiteralNode([readonlyField('kind', textType('omitted'))]),
        tsFactory.createTypeLiteralNode([
          readonlyField('kind', textType('present')),
          readonlyField('value', typeOf(data.value)),
        ]),
      ]);
    case 'tagged':
      return tsFactory.createUnionTypeNode(
        data.cases.map((arm) => {
          const payload = lookupDataType(ctx.ir.types, arm.payload);
          if (payload?.kind !== 'record')
            reject('ir-shape', arm.source, `Tagged arm ${arm.tag} requires record payload.`);
          return tsFactory.createTypeLiteralNode([
            readonlyField(data.discriminant, textType(arm.tag)),
            ...payload.fields.map(field),
          ]);
        })
      );
  }
}

const f = tsFactory;
const id = identifier;
const str = f.createStringLiteral;
const ret = f.createReturnStatement;
const conjunction = (values: readonly ts.Expression[]): ts.Expression =>
  values.length
    ? values
        .slice(1)
        .reduce<ts.Expression>(
          (left, right) =>
            f.createBinaryExpression(left, ts.SyntaxKind.AmpersandAmpersandToken, right),
          values[0]!
        )
    : f.createTrue();
const fn = (
  name: string,
  params: readonly ts.ParameterDeclaration[],
  type: ts.TypeNode,
  body: readonly ts.Statement[]
) =>
  f.createFunctionDeclaration(undefined, undefined, name, undefined, params, type, tsBlock(body));
const eq = (a: ts.Expression, b: ts.Expression) => f.createStrictEquality(a, b);
const a = id('a'),
  b = id('b');

/** Share one validator per reachable composite, including repeated subrecords.
 * Like equality helpers, readers follow the checked acyclic type table. */
export function moduleValueReader(ctx: DataContext, support: (name: string) => ts.Expression) {
  function read(
    type: ValueType,
    raw: ts.Expression,
    origin: ts.Expression,
    options?: readonly string[],
    trusted = false,
    constraints?: NumberConstraints | NumberListConstraints
  ): ts.Expression {
    if (options || isScalar(type))
      return lowerReadValue(
        ctx.ir,
        support,
        type,
        raw,
        origin,
        options,
        trusted,
        undefined,
        constraints
      );
    const data = lookupDataType(ctx.ir.types, type)!;
    if (
      data.kind !== 'record' &&
      data.kind !== 'optional' &&
      data.kind !== 'nullable' &&
      data.kind !== 'presence' &&
      data.kind !== 'tagged'
    )
      return lowerReadValue(
        ctx.ir,
        support,
        type,
        raw,
        origin,
        options,
        trusted,
        undefined,
        constraints
      );
    const usage = ctx.dataUsage.get(type)!;
    usage.reader ??= fn(
      usage.readName,
      [
        tsParam('$v', f.createKeywordTypeNode(ts.SyntaxKind.UnknownKeyword)),
        tsParam('$o', scalarType('text')),
      ],
      tsTypeNode(ctx, type),
      [ret(lowerReadValue(ctx.ir, support, type, id('$v'), id('$o'), undefined, false, read))]
    );
    return call(id(usage.readName), [raw, origin]);
  }
  return read;
}

/** Lower native TypeScript declarations for data types used by this unit. */
export function lowerDataDeclarations(ctx: DataContext): ts.Statement[] {
  // Validation requires data references to point to earlier types; visit users before dependencies.
  for (let idx = ctx.ir.types.length - 1; idx >= 0; idx--) {
    const dt = ctx.ir.types[idx]!,
      usage = ctx.dataUsage.get(`data:${idx}`)!;
    if (!usage.used) continue;
    const mark = (vt: ValueType) => {
      const sub = ctx.dataUsage.get(vt as DataRef);
      if (sub) sub.used = true;
      if (!usage.eq && !usage.same) return;
      const inner = lookupDataType(ctx.ir.types, vt);
      if (vt === 'tokens' || inner?.kind === 'text-list') ctx.needSameTokens = true;
      else if (sub && inner?.kind !== 'text-literal') {
        sub.eq ||= usage.eq;
        sub.same ||= usage.same;
      }
    };
    if (dt.kind === 'presence' || dt.kind === 'nullable' || dt.kind === 'optional') mark(dt.value);
    else if (dt.kind === 'record') dt.fields.forEach((f) => mark(f.type));
    else if (dt.kind === 'tagged') {
      dt.cases.forEach((arm) => {
        const payload = lookupDataType(ctx.ir.types, arm.payload);
        if (payload?.kind === 'record') payload.fields.forEach((f) => mark(f.type));
        else mark(arm.payload);
      });
    }
  }
  const out: ts.Statement[] = [];
  if (ctx.needSameTokens) {
    const every = call(member(a, 'every'), [
      f.createArrowFunction(
        undefined,
        undefined,
        [tsParam('v'), tsParam('i')],
        undefined,
        undefined,
        eq(id('v'), f.createElementAccessExpression(b, id('i')))
      ),
    ]);
    out.push(
      fn(
        ctx.sameTokensName ?? 'sameTokens',
        [tsParam('a', scalarType('tokens')), tsParam('b', scalarType('tokens'))],
        scalarType('bool'),
        [ret(conjunction([eq(member(a, 'length'), member(b, 'length')), every]))]
      )
    );
  }
  ctx.ir.types.forEach((dataType, idx) => {
    const usage = ctx.dataUsage.get(`data:${idx}`)!;
    if (!usage.used) return;
    const node = dataTypeNode(ctx, dataType);
    if (!node) return;
    out.push(f.createTypeAliasDeclaration(undefined, usage.alias, undefined, node));
    const comparison = (name: string, same: boolean) => {
      const cmp = (type: ValueType, left: ts.Expression, right: ts.Expression) =>
        lowerEquality(ctx, type, left, right, same);
      const compareFields = (fields: readonly DataField[], right: ts.Expression = b) =>
        conjunction(
          fields.map((field) => {
            const leftValue = member(a, field.name);
            const rightValue = member(right, field.name);
            if (!field.optional) return cmp(field.type, leftValue, rightValue);
            const has = (record: ts.Expression) =>
              call(member(id('Object'), 'hasOwn'), [record, str(field.name)]);
            return f.createConditionalExpression(
              has(a),
              undefined,
              conjunction([
                has(right),
                cmp(
                  field.type,
                  f.createNonNullExpression(leftValue),
                  f.createNonNullExpression(rightValue)
                ),
              ]),
              undefined,
              f.createLogicalNot(has(right))
            );
          })
        );
      let body: ts.Statement[];
      if (dataType.kind === 'number-list') {
        const every = call(member(a, 'every'), [
          f.createArrowFunction(
            undefined,
            undefined,
            [tsParam('v'), tsParam('i')],
            undefined,
            undefined,
            same
              ? call(member(id('Object'), 'is'), [
                  id('v'),
                  f.createElementAccessExpression(b, id('i')),
                ])
              : eq(id('v'), f.createElementAccessExpression(b, id('i')))
          ),
        ]);
        body = [ret(conjunction([eq(member(a, 'length'), member(b, 'length')), every]))];
      } else if (dataType.kind === 'plain') {
        const isArray = (value: ts.Expression) => call(member(id('Array'), 'isArray'), [value]);
        const equal = (left: ts.Expression, right: ts.Expression) =>
          same ? call(member(id('Object'), 'is'), [left, right]) : eq(left, right);
        const some = call(member(a, 'some'), [
          f.createArrowFunction(
            undefined,
            undefined,
            [tsParam('v'), tsParam('i')],
            undefined,
            undefined,
            f.createLogicalNot(equal(id('v'), f.createElementAccessExpression(b, id('i'))))
          ),
        ]);
        body = [
          ret(
            f.createConditionalExpression(
              conjunction([isArray(a), isArray(b)]),
              undefined,
              conjunction([eq(member(a, 'length'), member(b, 'length')), f.createLogicalNot(some)]),
              undefined,
              equal(a, b)
            )
          ),
        ];
      } else if (dataType.kind === 'record') body = [ret(compareFields(dataType.fields))];
      else if (dataType.kind === 'nullable' || dataType.kind === 'optional') {
        const absent = dataType.kind === 'nullable' ? f.createNull() : f.createVoidZero();
        body = [
          ret(
            f.createConditionalExpression(
              eq(a, absent),
              undefined,
              eq(b, absent),
              undefined,
              conjunction([f.createStrictInequality(b, absent), cmp(dataType.value, a, b)])
            )
          ),
        ];
      } else if (dataType.kind === 'presence')
        body = [
          ret(
            f.createConditionalExpression(
              eq(member(a, 'kind'), str('omitted')),
              undefined,
              eq(member(b, 'kind'), str('omitted')),
              undefined,
              conjunction([
                eq(member(b, 'kind'), str('present')),
                cmp(dataType.value, member(a, 'value'), member(b, 'value')),
              ])
            )
          ),
        ];
      else if (dataType.kind === 'tagged') {
        const disc = dataType.discriminant;
        const cast = f.createAsExpression(b, f.createTypeQueryNode(a));
        body = [
          f.createIfStatement(
            f.createStrictInequality(member(a, disc), member(b, disc)),
            ret(f.createFalse())
          ),
          f.createSwitchStatement(
            member(a, disc),
            f.createCaseBlock(
              dataType.cases.map((arm) => {
                const payload = lookupDataType(ctx.ir.types, arm.payload);
                return f.createCaseClause(str(arm.tag), [
                  ret(
                    payload?.kind === 'record'
                      ? compareFields(payload.fields, cast)
                      : f.createTrue()
                  ),
                ]);
              })
            )
          ),
        ];
      } else body = [ret(eq(a, b))];
      return fn(
        name,
        [
          tsParam('a', f.createTypeReferenceNode(usage.alias)),
          tsParam('b', f.createTypeReferenceNode(usage.alias)),
        ],
        scalarType('bool'),
        body
      );
    };
    if (usage.reader) out.push(usage.reader);
    if (usage.eq) out.push(comparison(usage.eqName, false));
    if (usage.same) out.push(comparison(usage.sameName, true));
  });
  return out;
}
