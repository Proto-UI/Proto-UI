/** Unary/binary operator and capability-operation expression lowering to Rust. */
import { AUTHORING_DATE_OPTIONS, AUTHORING_NUMBER_OPTIONS } from '@proto.ui/core/internal';
import type { BinOp, Expr, ValueType } from '../../ir.ts';
import { LIST_OPERATIONS, recordFields } from '../../ir.ts';
import { path, type Expr as R } from '../rust-ast.ts';
import {
  rBin,
  rBorrow,
  rCall,
  rField,
  rMethod,
  rPath,
  rType,
  type RustTypes,
} from '../rust-data.ts';
import type { RustEnv, RustExprs, Val } from '../rust-expr.ts';

const OPS: Partial<Record<BinOp, Extract<R, { kind: 'binary' }>['op']>> = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
  mod: '%',
  lt: '<',
  lte: '<=',
  gt: '>',
  gte: '>=',
  and: '&&',
  or: '||',
};

export interface OperatorContext {
  types: RustTypes;
  expr(e: Expr, env: RustEnv, wantOwned?: boolean): Val;
  narrow(test: Expr, truthy: boolean, env: RustEnv): RustEnv;
  str(v: Val): R;
  copy(t: ValueType): boolean;
  bor(v: Val): R;
  own(v: Val, to: ValueType): R;
  lookup?: (
    e: Extract<Expr, { kind: 'capOp' }>,
    env: RustEnv,
    x: Pick<RustExprs, 'expr' | 'bor' | 'own'>
  ) => Val;
}

export function storedBinary(
  e: Extract<Expr, { kind: 'bin' }>,
  env: RustEnv,
  ctx: OperatorContext
): Val {
  const { types, expr, narrow, str, copy, bor, own } = ctx;
  if (e.op === 'concat') {
    const l = expr(e.left, env, true);
    const r = expr(e.right, env);
    return {
      e: l.owned
        ? rBin('+', l.e, str(r))
        : rMethod({ kind: 'array', items: [str(l), str(r)] }, 'concat'),
      t: 'text',
      owned: true,
    };
  }
  const l = expr(e.left, env);
  const r = expr(
    e.right,
    e.op === 'and' ? narrow(e.left, true, env) : e.op === 'or' ? narrow(e.left, false, env) : env
  );
  if (e.op === 'eq' || e.op === 'neq') {
    const op = e.op === 'eq' ? '==' : '!=';
    if (types.nullable(l.t) !== types.nullable(r.t)) {
      const some = types.nullable(l.t) ? l.t : r.t;
      return { e: rBin(op, own(l, some), own(r, some)), t: 'bool', owned: true };
    }
    const t = e.operandType ?? l.t;
    const [a, b] = t === 'text' ? [str(l), str(r)] : copy(t) ? [l.e, r.e] : [bor(l), bor(r)];
    return { e: rBin(op, a, b), t: 'bool', owned: true };
  }
  // Text order is JS's UTF-16 code-unit order, not Rust's UTF-8 byte order.
  if (/^(lt|lte|gt|gte)$/.test(e.op) && (e.operandType ?? l.t) === 'text') {
    const units = (x: typeof l) => rMethod(str(x), 'encode_utf16');
    const order = rMethod(units(l), 'cmp', [units(r)]);
    return { e: rMethod(order, `is_${e.op.replace('te', 'e')}`), t: 'bool', owned: true };
  }
  const bool = /^(lt|lte|gt|gte|and|or)$/.test(e.op);
  return { e: rBin(OPS[e.op]!, l.e, r.e), t: bool ? 'bool' : 'number', owned: true };
}

/** `value ?? fallback`: the value of an `Option`, else the fallback, borrowed when both are. */
function coalesce(
  e: Extract<Expr, { kind: 'capOp' }>,
  env: RustEnv,
  { types, expr, str, copy, own }: OperatorContext
): Val {
  const value = expr(e.args[0]!, env);
  const fallback = expr(e.args[1]!, env);
  const t = types.nullable(value.t) ?? value.t;
  // A method borrows its place by itself.
  const place = value.e.kind === 'unary' && value.e.op === '&' ? value.e.expr : value.e;
  if (copy(t)) return { e: rMethod(place, 'unwrap_or', [fallback.e]), t, owned: true };
  if (t === 'text' && !value.owned && !fallback.owned)
    return {
      e: rMethod(rMethod(place, 'as_deref'), 'unwrap_or', [str(fallback)]),
      t,
      owned: false,
    };
  return {
    e: rMethod(value.owned ? place : rMethod(place, 'clone'), 'unwrap_or_else', [
      { kind: 'closure', params: [], body: own(fallback, t) },
    ]),
    t,
    owned: true,
  };
}

/** A date in the words of a locale, with the options that the call states. */
function formatDate(
  e: Extract<Expr, { kind: 'capOp' }>,
  env: RustEnv,
  { expr, str }: OperatorContext
): Val {
  const [civil, locale, options] = e.args;
  if (options?.kind !== 'record') throw new Error('date options reached Rust lowering unstated');
  return {
    e: rCall('p::format_date', [
      str(expr(civil!, env)),
      str(expr(locale!, env)),
      rBorrow({
        kind: 'struct',
        path: path('p::DateOptions'),
        fields: Object.keys(AUTHORING_DATE_OPTIONS).map((option) => {
          const given = options.fields.find((f) => f.name === option);
          return {
            name: option.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
            value: given ? rCall('Some', [str(expr(given.value, env))]) : rPath('None'),
          };
        }),
      }),
    ]),
    t: 'text',
    owned: true,
  };
}

/** What a number is in a format, with its options as the support crate takes them. */
function numberFormat(
  e: Extract<Expr, { kind: 'capOp' }>,
  env: RustEnv,
  { types, expr, str }: OperatorContext
): Val {
  const options = e.args.at(-1)!;
  const given = expr(options, env);
  const fields = recordFields(options, types.data(given.t)).map((field) => {
    const value = expr(field.value, env);
    if (!field.optional)
      return {
        ...field,
        e: rCall('Some', [value.t === 'number' || value.t === 'bool' ? value.e : str(value)]),
      };
    const place = value.e.kind === 'unary' && value.e.op === '&' ? value.e.expr : value.e;
    return { ...field, e: value.t === 'text' ? rMethod(place, 'as_deref') : place };
  });
  const [helper, t] = (
    { format: ['number_text', 'text'], parse: ['number_from', 'number'] } as const
  )[e.op as 'format' | 'parse'] ?? ['can_format', 'bool'];
  return {
    e: rCall(`p::${helper}`, [
      ...e.args.slice(0, -1).map((arg, i) => {
        const value = expr(arg, env);
        return i === 0 && e.op === 'format' ? value.e : str(value);
      }),
      rBorrow(
        fields.length
          ? {
              kind: 'struct',
              path: path('p::NumberOptions'),
              fields: Object.keys(AUTHORING_NUMBER_OPTIONS).map((option) => ({
                name: option.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
                value: fields.find(({ name }) => name === option)?.e ?? rPath('None'),
              })),
            }
          : rCall('p::NumberOptions::default')
      ),
    ]),
    t,
    owned: true,
  };
}

export function storedCapabilityOp(
  e: Extract<Expr, { kind: 'capOp' }>,
  env: RustEnv,
  ctx: OperatorContext
): Val {
  const { types, expr, str, copy, bor, own, lookup } = ctx;
  if (e.cap === 'value' && e.op === 'null')
    return {
      e: { kind: 'path', path: path('None', [types.type(types.nullable(e.type!)!)]) },
      t: e.type!,
      owned: true,
    };
  if (e.cap === 'data' && e.op === 'none')
    return { e: rPath('p::Plain::Empty'), t: e.type!, owned: true };
  if (e.cap === 'data' && e.op === 'of') {
    const given = expr(e.args[0]!, env, true);
    const value = own(given, types.isLiteral(given.t) ? 'text' : given.t);
    return { e: rCall('p::Plain::from', [value]), t: e.type!, owned: true };
  }
  if (e.cap === 'value' && e.op === 'coalesce') return coalesce(e, env, ctx);
  if (e.cap === 'date' && e.op === 'format') return formatDate(e, env, ctx);
  if (e.cap === 'number') return numberFormat(e, env, ctx);
  if (e.cap === 'anatomy' && lookup) return lookup(e, env, { expr, bor, own });
  const a = e.args.map((x) => expr(x, env));
  if (e.cap === 'data')
    return {
      e: rMethod(a[0]!.e, e.op === 'isEmpty' ? 'is_empty' : 'text_length'),
      t: e.op === 'isEmpty' ? 'bool' : 'number',
      owned: true,
    };
  if (e.cap === 'text' && e.op === 'contains')
    return { e: rMethod(str(a[0]!), 'contains', [str(a[1]!)]), t: 'bool', owned: true };
  if (e.cap === 'text' && e.op === 'utf16Length')
    return {
      e: {
        kind: 'cast',
        expr: rMethod(rMethod(str(a[0]!), 'encode_utf16'), 'count'),
        to: rType('f64'),
      },
      t: 'number',
      owned: true,
    };
  if (e.cap === 'text' && e.op === 'fold')
    return { e: rCall('p::fold_text', [str(a[0]!)]), t: 'text', owned: true };
  if (e.cap === 'text' && e.op === 'sliceUtf16')
    return { e: rCall('p::slice_utf16', [str(a[0]!), a[1]!.e, a[2]!.e]), t: 'text', owned: true };
  if (e.cap === 'text' && e.op === 'trim')
    return { e: rCall('p::trim_text', [str(a[0]!)]), t: 'text', owned: true };
  if (e.cap === 'text' && e.op === 'keep')
    return { e: rCall('p::keep_text', a.map(str)), t: 'text', owned: true };
  if (e.cap === 'text' && e.op === 'fromNumber')
    return { e: rCall('p::format_number', [a[0]!.e]), t: 'text', owned: true };
  if (e.cap === 'list') {
    if (e.op === 'length')
      return {
        e: { kind: 'cast', expr: rMethod(a[0]!.e, 'len'), to: rType('f64') },
        t: 'number',
        owned: true,
      };
    const { args, gives } = LIST_OPERATIONS[e.op]!;
    const values = a.map((value, index) => {
      if (args[index] === 'number') return value.e;
      return args[index] === 'item' && value.t === 'number' ? rBorrow(value.e) : bor(value);
    });
    const name = e.op.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    const t = gives === 'list' ? a[0]!.t : gives === 'item' ? a[args.indexOf('item')]!.t : gives;
    return { e: rCall(`p::list_${name}`, values), t, owned: true };
  }
  // The part holds the lease of its view.
  if (e.cap === 'view' && e.op === 'isCurrent')
    return {
      e: rMethod(rField(rPath('self'), 'view_epoch'), 'is_current'),
      t: 'bool',
      owned: true,
    };
  if (e.cap === 'clock' && e.op === 'now') {
    const since = rMethod(rCall('::std::time::SystemTime::now'), 'duration_since', [
      rPath('::std::time::UNIX_EPOCH'),
    ]);
    const ms = rBin('*', rMethod(rPath('d'), 'as_secs_f64'), { kind: 'float', value: 1000 });
    return {
      e: rMethod(since, 'map_or', [
        { kind: 'float', value: 0 },
        { kind: 'closure', params: [{ pat: { kind: 'ident', name: 'd' } }], body: ms },
      ]),
      t: 'number',
      owned: true,
    };
  }
  throw new Error(`capability operation ${e.cap}.${e.op} is not admitted to Rust lowering`);
}
