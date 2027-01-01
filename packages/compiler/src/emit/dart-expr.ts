/**
 * Expression lowering, static type queries, flow narrowing, constant boolean
 * evaluation, and purity analysis for native Dart lowering.
 */
import type { Behavior, ComponentBody, DataType, Expr as IrExpr, ValueType } from '../ir.ts';
import { staticConstBool } from '../middle/body-facts.ts';
import type { LoweredUnit } from '../middle.ts';
import type { NameAllocator } from './names.ts';
import type { Expr, Type } from './dart-ast.ts';
import type { DartData } from './dart-data.ts';
import {
  BIN,
  bin,
  call,
  isNull,
  literal,
  member,
  name,
  strings,
  type DartEnv,
  type DartHost,
} from './dart-values.ts';
import { lowerCapOpExpr, wholeOf, type DartCapsContext } from './dart-caps.ts';

export interface DartExprContext {
  readonly unit: LoweredUnit;
  readonly body: ComponentBody;
  readonly host: DartHost;
  readonly data: DartData;
  readonly byId: ReadonlyMap<string, Behavior>;
  readonly localTypes: ReadonlyMap<string, ValueType>;
  readonly memberName: ReadonlyMap<string, string>;
  readonly readContexts: Set<string>;
  dataOf(t: ValueType | undefined): DataType | undefined;
  type(t: ValueType, generic?: boolean): Type;
  sameHelper(t: ValueType): string;
  isTokens(t: ValueType | undefined): boolean;
  isPresence(t: ValueType | undefined): boolean;
  on(memberName: string): Expr;
  storage(kind: string, id: string, env: DartEnv | undefined): Expr;
  invoke(id: string, args: Expr[], env: DartEnv | undefined): Expr;
  methodName(id: string): string;
  locals(): NameAllocator;
  markCasts(): void;
  markTaskRequested(fnId: string): void;
  markActionRequested(fnId: string): void;
}

export interface DartExprLowerer {
  readonly capsContext: DartCapsContext;
  typeOf(e: IrExpr, env: DartEnv | undefined): ValueType | undefined;
  narrow(test: IrExpr, truthy: boolean, env: DartEnv): DartEnv;
  constBool(e: IrExpr, env: DartEnv | undefined): boolean | undefined;
  expr(e: IrExpr, env: DartEnv | undefined): Expr;
  pureExpr(e: IrExpr, env: DartEnv): boolean;
}

export function createDartExprLowerer(ctx: DartExprContext): DartExprLowerer {
  const { unit, body, host, data, byId, localTypes, memberName, readContexts, dataOf, type } = ctx;

  /** The case a switch has narrowed a union local to. */
  const caseOf = (e: IrExpr, env: DartEnv | undefined) =>
    e.kind === 'ref' ? env?.cases.get(e.id) : undefined;

  /** The cases of a union whose record payload has the field, within the narrowed case. */
  const carriers = (dt: Extract<DataType, { kind: 'tagged' }>, field: string, tag?: string) =>
    dt.cases.filter((c) => {
      const payload = dataOf(c.payload);
      return (
        (!tag || c.tag === tag) &&
        payload?.kind === 'record' &&
        payload.fields.some((f) => f.name === field)
      );
    });

  /** Static type of an expression where lowering depends on it. */
  const typeOf = (e: IrExpr, env: DartEnv | undefined): ValueType | undefined => {
    switch (e.kind) {
      case 'lit':
        if (e.value.kind === 'numbers') {
          const idx = unit.ir.types.findIndex((dt) => dt.kind === 'number-list');
          return idx >= 0 ? `data:${idx}` : undefined;
        }
        if (e.value.kind === 'texts') {
          const idx = unit.ir.types.findIndex((dt) => dt.kind === 'text-list');
          return idx >= 0 ? `data:${idx}` : undefined;
        }
        return e.value.kind;
      case 'prop':
        return body.props.find((p) => p.id === e.id)?.type;
      case 'state':
      case 'capture':
        return body.fields.find((f) => f.binding.id === e.id)?.binding.type;
      case 'context':
        return body.consumes.find((c) => c.binding.id === e.id)?.binding.type;
      case 'derived':
      case 'call':
        return byId.get(e.kind === 'call' ? e.fn : e.id)?.binding.type;
      case 'ref':
        return env ? localTypes.get(e.id) : undefined;
      case 'cond':
        return typeOf(e.then, env) ?? typeOf(e.else, env);
      case 'field': {
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'presence' || dt?.kind === 'nullable') return dt.value;
        if (dt?.kind === 'record') return dt.fields.find((f) => f.name === e.field)?.type;
        if (dt?.kind === 'tagged') {
          const hit = carriers(dt, e.field, caseOf(e.value, env))[0];
          const payload = dataOf(hit?.payload);
          return payload?.kind === 'record'
            ? payload.fields.find((f) => f.name === e.field)?.type
            : undefined;
        }
        return undefined;
      }
      case 'record':
      case 'tagged':
        return e.type;
      case 'list':
        return 'tokens';
      case 'capOp':
        return unit.expressionTypes.get(e);
      default:
        return undefined;
    }
  };

  /** The presence a test checks and whether it holds when the test does. */
  const presenceTest = (e: IrExpr, env: DartEnv | undefined) => {
    if (e.kind === 'hasValue') return { value: e.value, present: true };
    if (
      e.kind === 'bin' &&
      (e.op === 'eq' || e.op === 'neq') &&
      e.left.kind === 'tag' &&
      e.right.kind === 'lit' &&
      e.right.value.kind === 'text' &&
      ctx.isPresence(typeOf(e.left.value, env))
    )
      return {
        value: e.left.value,
        present: (e.right.value.value === 'present') === (e.op === 'eq'),
      };
    return undefined;
  };

  /** Dart promotes through `&&` when true and through `||` when false. */
  const narrow = (test: IrExpr, truthy: boolean, env: DartEnv): DartEnv => {
    if (test.kind === 'bin' && test.op === (truthy ? 'and' : 'or'))
      return narrow(test.right, truthy, narrow(test.left, truthy, env));
    if (test.kind === 'unary' && test.op === 'not') return narrow(test.value, !truthy, env);
    const check = presenceTest(test, env);
    if (!check || check.present !== truthy || check.value.kind !== 'ref') return env;
    return { ...env, promoted: new Set(env.promoted).add(check.value.id) };
  };

  /** A constant boolean value Dart's flow analysis knows for a test expression. */
  const constBool = (e: IrExpr, env: DartEnv | undefined): boolean | undefined => {
    const known = staticConstBool(e);
    if (known !== undefined) return known;
    if (e.kind === 'state' && env?.staged.has(e.id)) return env.knownBools.get(e.id);
    if (e.kind === 'ref') {
      const local = env?.locals.get(e.id);
      return local?.kind === 'bool' ? local.value : undefined;
    }
    if (e.kind === 'unary' && e.op === 'not') {
      const inner = constBool(e.value, env);
      return inner === undefined ? undefined : !inner;
    }
    if (e.kind === 'bin' && (e.op === 'and' || e.op === 'or')) {
      // One side settles it: false for `and`, true for `or`.
      const settled = e.op === 'or';
      if (constBool(e.left, env) === settled) return settled;
      if (env && constBool(e.right, env) === settled && pureExpr(e.left, env)) return settled;
    }
    return undefined;
  };

  /** A number or position of parts compared with a whole number stays an int on both sides. */
  const countTest = (e: Extract<IrExpr, { kind: 'bin' }>, env: DartEnv | undefined) => {
    const op = e.op === 'eq' ? '==' : e.op === 'neq' ? '!=' : BIN[e.op]!;
    const { left, right } = e;
    if (!/^(eq|neq|lte?|gte?)$/.test(e.op) || left.kind !== 'capOp') return undefined;
    const value = wholeOf(right);
    if (left.cap !== 'anatomy' || value === undefined) return undefined;
    // The int of a count or position is what `toDouble` converts.
    const count = expr(left, env);
    if (count.kind !== 'call' || count.fn.kind !== 'member' || count.fn.name !== 'toDouble')
      return undefined;
    return bin(op, count.fn.on, { kind: 'int', value });
  };

  const capsContext: DartCapsContext = {
    unit,
    body,
    host,
    data,
    dataOf,
    type,
    sameHelper: ctx.sameHelper,
    methodName: ctx.methodName,
    locals: ctx.locals,
    markActionRequested: ctx.markActionRequested,
    markTaskRequested: ctx.markTaskRequested,
    expr: (e, env) => expr(e, env),
    typeOf,
    constBool,
  };

  const expr = (e: IrExpr, env: DartEnv | undefined): Expr => {
    const sub = (x: IrExpr) => expr(x, env);
    switch (e.kind) {
      case 'lit':
        return literal(e.value);
      case 'ref':
        return env!.locals.get(e.id)!;
      case 'prop':
      case 'state':
      case 'capture':
        return ctx.storage(e.kind, e.id, env);
      case 'context': {
        readContexts.add(e.id);
        const consumed = body.consumes.find((item) => item.binding.id === e.id);
        const src = ctx.on(memberName.get(e.id)!);
        if (!consumed?.optional) return call(member(src, 'read'));
        const optDt = dataOf(consumed.binding.type);
        if (optDt?.kind !== 'tagged')
          throw new Error(`optional context ${e.id} must be a tagged Option type`);
        type(consumed.binding.type);
        const noneCase = optDt.cases.find((item) => item.tag === 'none')!;
        const someCase = optDt.cases.find((item) => item.tag === 'some')!;
        const noneExpr = call(name(data.variant(consumed.binding.type, 'none').name), [
          call(name(type(noneCase.payload).name)),
        ]);
        const someExpr = call(name(data.variant(consumed.binding.type, 'some').name), [
          call(name(type(someCase.payload).name), [
            {
              kind: 'named',
              name: 'value',
              value: call(member({ kind: 'postfix', op: '!', expr: src }, 'read')),
            },
          ]),
        ]);
        return { kind: 'cond', test: isNull(src, false), then: noneExpr, else: someExpr };
      }
      case 'derived':
        return ctx.invoke(e.id, [], env);
      case 'call':
        return ctx.invoke(e.fn, e.args.map(sub), env);
      case 'unary':
        if (e.op === 'not' && e.value.kind === 'hasValue') return isNull(sub(e.value.value), false);
        return { kind: 'unary', op: e.op === 'not' ? '!' : '-', expr: sub(e.value) };
      case 'hasValue':
        return isNull(sub(e.value), true);
      case 'tag': {
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'tagged') return member(sub(e.value), dt.discriminant);
        if (dt?.kind !== 'presence')
          throw new Error('a tag of an untyped value reached Dart lowering');
        return {
          kind: 'cond',
          test: isNull(sub(e.value), true),
          then: { kind: 'string', value: 'present' },
          else: { kind: 'string', value: 'omitted' },
        };
      }
      case 'field': {
        const t = typeOf(e.value, env);
        const dt = dataOf(t);
        const v = sub(e.value);
        if (dt?.kind === 'record') return member(v, e.field);
        if (dt?.kind === 'tagged') {
          if (e.field === dt.discriminant) return member(v, e.field);
          const narrowed = caseOf(e.value, env);
          const hits = carriers(dt, e.field, narrowed);
          if (hits.length === 0)
            throw new Error(`field ${e.field} does not exist on tagged union ${t}`);
          if (hits.length === 1) {
            if (!narrowed) ctx.markCasts();
            const target: Expr = narrowed
              ? v
              : { kind: 'as', expr: v, type: data.variant(t!, hits[0]!.tag) };
            return member(member(target, data.payload(t!)), e.field);
          }
          const payload = data.payload(t!);
          return {
            kind: 'switchExpr',
            subject: v,
            cases: hits.map((arm) => ({
              type: data.variant(t!, arm.tag),
              field: payload,
              bind: 'p',
              value: member(name('p'), e.field),
            })),
            ...(hits.length < dt.cases.length
              ? {
                  fallback: {
                    kind: 'throw',
                    expr: call(name('StateError'), [
                      { kind: 'string', value: `Missing ${e.field}` },
                    ]),
                  },
                }
              : {}),
          };
        }
        const there: Expr =
          e.value.kind === 'ref' && env?.promoted.has(e.value.id)
            ? v
            : { kind: 'postfix', op: '!', expr: v };
        return data.boxes(t) ? data.unboxed(there) : there;
      }
      case 'record':
        return call(
          name(type(e.type).name),
          e.fields.map((f) => ({ kind: 'named', name: f.name, value: sub(f.value) }))
        );
      case 'tagged':
        if (dataOf(e.type)?.kind === 'tagged')
          return call(name(data.variant(e.type, e.tag).name), [sub(e.payload)]);
        if (e.tag === 'omitted') return { kind: 'null' };
        return data.boxes(e.type) ? data.boxed(sub(e.payload)) : sub(e.payload);
      case 'list': {
        const isNumberList = dataOf(e.type)?.kind === 'number-list';
        const elemType = { name: isNumberList ? 'double' : 'String' };
        return e.items.length && e.items.every((item) => item.kind === 'lit')
          ? { kind: 'list', const: true, type: elemType, items: e.items.map(sub) }
          : e.items.length
            ? {
                kind: 'call',
                fn: member({ kind: 'name', name: 'List', types: [elemType] }, 'unmodifiable'),
                args: [{ kind: 'list', type: elemType, items: e.items.map(sub) }],
              }
            : isNumberList
              ? { kind: 'list', const: true, type: elemType, items: [] }
              : strings([]);
      }
      case 'cond': {
        // Dart reports the arm a constant test never takes as dead code.
        const known = constBool(e.test, env);
        if (known !== undefined) return expr(known ? e.then : e.else, env);
        const t = env ? narrow(e.test, true, env) : env;
        const f = env ? narrow(e.test, false, env) : env;
        return { kind: 'cond', test: sub(e.test), then: expr(e.then, t), else: expr(e.else, f) };
      }
      case 'bin': {
        const count = countTest(e, env);
        if (count) return count;
        if (e.op === 'and' || e.op === 'or') {
          const known = constBool(e, env);
          if (known !== undefined) return { kind: 'bool', value: known };
          // The side that is known decides nothing here.
          if (constBool(e.left, env) !== undefined) return sub(e.right);
          if (constBool(e.right, env) === (e.op === 'and')) return sub(e.left);
        }
        const l = sub(e.left),
          r =
            env && (e.op === 'and' || e.op === 'or')
              ? expr(e.right, narrow(e.left, e.op === 'and', env))
              : sub(e.right);
        const t = e.operandType ?? typeOf(e.left, env);
        if (e.op === 'mod') return call(member(l, 'remainder'), [r]);
        if (e.op === 'eq' || e.op === 'neq') {
          const check = presenceTest(e, env);
          if (check) return isNull(sub(check.value), check.present);
          const isPlain = dataOf(t)?.kind === 'plain';
          if (isPlain || ctx.isTokens(t)) {
            const same = call(name(host.support(isPlain ? 'protoEqualPlain' : 'sameTokens')), [
              l,
              r,
            ]);
            return e.op === 'eq' ? same : { kind: 'unary', op: '!', expr: same };
          }
          return bin(e.op === 'eq' ? '==' : '!=', l, r);
        }
        // Text order is UTF-16 code-unit order in JavaScript and in Dart's compareTo.
        if (t === 'text' && /^(lt|lte|gt|gte)$/.test(e.op))
          return bin(BIN[e.op]!, call(member(l, 'compareTo'), [r]), { kind: 'int', value: 0 });
        return bin(BIN[e.op]!, l, r);
      }
      case 'capOp':
        return lowerCapOpExpr(capsContext, e, env);
      case 'prepared': {
        const operand = env?.prepared.get(e.slot)?.[e.index];
        if (!operand)
          throw new Error('a prepared operand reached Dart lowering outside its effect');
        return name(operand);
      }
    }
  };

  const pureExpr = (e: IrExpr, env: DartEnv): boolean => {
    switch (e.kind) {
      case 'lit':
      case 'ref':
      case 'state':
      case 'prop':
      case 'capture':
      case 'prepared':
        return true;
      case 'unary':
      case 'tag':
      case 'hasValue':
        return pureExpr(e.value, env);
      case 'bin':
        return pureExpr(e.left, env) && pureExpr(e.right, env);
      case 'cond':
        return pureExpr(e.test, env) && pureExpr(e.then, env) && pureExpr(e.else, env);
      case 'record':
        return e.fields.every((f) => pureExpr(f.value, env));
      case 'tagged':
        return pureExpr(e.payload, env);
      case 'list':
        return e.items.every((item) => pureExpr(item, env));
      case 'field': {
        if (!pureExpr(e.value, env)) return false;
        const dt = dataOf(typeOf(e.value, env));
        if (dt?.kind === 'record') return true;
        if (dt?.kind === 'tagged')
          return e.field === dt.discriminant || Boolean(caseOf(e.value, env));
        if (dt?.kind === 'presence' || dt?.kind === 'nullable')
          return e.value.kind === 'ref' && env.promoted.has(e.value.id);
        return false;
      }
      default:
        return false;
    }
  };

  return { capsContext, typeOf, narrow, constBool, expr, pureExpr };
}
