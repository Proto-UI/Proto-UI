/** Unary/binary operator and capability-operation expression lowering to Rust. */
import type { BinOp, Expr, ValueType } from '../../ir.ts';
import { LIST_OPERATIONS } from '../../ir.ts';
import type { Expr as R } from '../rust-ast.ts';
import { rBin, rBorrow, rCall, rMethod, rPath, rType } from '../rust-data.ts';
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
  const { expr, narrow, str, copy, bor } = ctx;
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

export function storedCapabilityOp(
  e: Extract<Expr, { kind: 'capOp' }>,
  env: RustEnv,
  ctx: OperatorContext
): Val {
  const { expr, str, bor, own, lookup } = ctx;
  if (e.cap === 'anatomy' && lookup) return lookup(e, env, { expr, bor, own });
  const a = e.args.map((x) => expr(x, env));
  if (e.type && e.cap === 'value' && e.op === 'null')
    return { e: rPath('p::DynamicValue::Null'), t: e.type, owned: true };
  if (e.type && e.cap === 'data') {
    if (e.op === 'emptyRecord')
      return { e: rCall('p::OpenRecord::default'), t: e.type, owned: true };
    if (e.op === 'pack')
      return { e: rCall('p::DynamicValue::from', [own(a[0]!, a[0]!.t)]), t: e.type, owned: true };
    if (e.op === 'withKey')
      return {
        e: rMethod(a[0]!.e, 'with_key', [str(a[1]!), own(a[2]!, a[2]!.t)]),
        t: e.type,
        owned: true,
      };
  }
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
