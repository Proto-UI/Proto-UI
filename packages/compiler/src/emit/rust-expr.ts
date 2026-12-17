/**
 * Portable expressions as Rust expressions. A value is either owned (a temporary or a `Copy`
 * scalar) or borrowed (`&str` or `&T`); BehaviorFacts.lastUse decides when a local moves.
 */
import type { BinOp, Expr, LiteralValue, SourceSpan, ValueType } from '../ir.ts';
import { reject } from '../targets/validate.ts';
import { path, type Expr as R } from './rust-ast.ts';
import {
  rBin,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rMethod,
  rPath,
  rStr,
  rType,
  type RustTypes,
} from './rust-data.ts';

export interface Val {
  e: R;
  t: ValueType;
  owned: boolean;
}
export interface RustEnv {
  locals: ReadonlyMap<string, Val>;
  /** Tag known on a path, and the arm binding that holds its payload while in scope. */
  narrowed: ReadonlyMap<string, readonly [tag: string, payload?: R]>;
  read(id: string): Val;
  lastUse: ReadonlySet<Expr>;
  /** Operands of a taken effect slot while its guarded effect is delivered. */
  prepared?: ReadonlyMap<string, { e: R; operands: readonly ValueType[] }>;
}
export interface RustExprs {
  expr(e: Expr, env: RustEnv, wantOwned?: boolean): Val;
  narrow(test: Expr, truthy: boolean, env: RustEnv): RustEnv;
  own(v: Val): R;
  bor(v: Val): R;
  str(v: Val): R;
  text(value: string): R;
}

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

/** `f64` literal with the exact bits: the shortest round-trip decimal Rust parses back. */
export function rNumber(bits: string): R {
  const value = new Float64Array(new BigUint64Array([BigInt(`0x${bits}`)]).buffer)[0]!;
  if (Number.isNaN(value)) return rPath('f64::NAN');
  const magnitude: R = Number.isFinite(value)
    ? { kind: 'float', value: Math.abs(value) }
    : rPath('f64::INFINITY');
  return value < 0 || Object.is(value, -0)
    ? { kind: 'unary', op: '-', expr: magnitude }
    : magnitude;
}

/**
 * @param call a pure or init behavior's current value with its arguments; the caller adds the
 * storage it reads.
 */
export function rustExprs(
  types: RustTypes,
  source: SourceSpan,
  call: (fn: string, args: R[], env: RustEnv) => Val
): RustExprs {
  const copy = (t: ValueType) => types.copy(t);
  const text = (value: string): R => {
    for (const ch of value) {
      const code = ch.codePointAt(0)!;
      if (code >= 0xd800 && code <= 0xdfff)
        reject(
          'host-lowering',
          source,
          'GPUI Rust strings cannot represent unpaired UTF-16 surrogates.'
        );
    }
    return rStr(value);
  };
  const own = ({ e, t, owned }: Val): R =>
    owned || copy(t) ? e : t === 'text' ? rCall('String::from', [e]) : rMethod(e, 'clone');
  const bor = ({ e, t, owned }: Val): R =>
    copy(t) || !owned ? e : t === 'text' ? rMethod(e, 'as_str') : rBorrow(e);
  const str = ({ e, owned }: Val): R => (owned ? rMethod(e, 'as_str') : e);
  /** A member of a place: an owned base moves it out, else it is borrowed. */
  const member = (place: R, t: ValueType, ownedBase = false): Val =>
    copy(t) || ownedBase
      ? { e: place, t, owned: true }
      : { e: t === 'text' ? rMethod(place, 'as_str') : rBorrow(place), t, owned: false };
  /** Field access needs no explicit borrow of its base. */
  const base = (e: R): R => (e.kind === 'unary' && e.op === '&' ? e.expr : e);

  const literal = (lit: LiteralValue): Val => {
    if (lit.kind === 'bool')
      return { e: { kind: 'bool', value: lit.value }, t: 'bool', owned: true };
    if (lit.kind === 'number') return { e: rNumber(lit.bits), t: 'number', owned: true };
    if (lit.kind === 'text') return { e: text(lit.value), t: 'text', owned: false };
    const tokens = rType('Str');
    return {
      e: {
        kind: 'block',
        block: {
          stmts: [
            {
              kind: 'item',
              item: {
                kind: 'static',
                name: 'T',
                type: { kind: 'ref', to: { kind: 'slice', of: tokens } },
                value: rBorrow({
                  kind: 'array',
                  items: lit.values.map((v) => rCall('Str::new_static', [text(v)])),
                }),
              },
            },
          ],
          tail: rCall('g::ArcCow::Borrowed', [rPath('T')]),
        },
      },
      t: 'tokens',
      owned: true,
    };
  };

  const narrow = (test: Expr, truthy: boolean, env: RustEnv): RustEnv => {
    if (
      test.kind === 'bin' &&
      (test.op === 'eq' || test.op === 'neq') &&
      (test.op === 'eq') === truthy &&
      test.left.kind === 'tag' &&
      test.left.value.kind === 'ref' &&
      test.right.kind === 'lit' &&
      test.right.value.kind === 'text'
    )
      return {
        ...env,
        narrowed: new Map(env.narrowed).set(test.left.value.id, [test.right.value.value]),
      };
    return env;
  };

  const expr = (e: Expr, env: RustEnv, wantOwned = false): Val => {
    switch (e.kind) {
      case 'lit':
        return literal(e.value);
      case 'ref': {
        const local = env.locals.get(e.id)!;
        if (copy(local.t) || (wantOwned && local.owned && env.lastUse.has(e)))
          return { ...local, owned: true };
        return local.owned ? { e: bor(local), t: local.t, owned: false } : local;
      }
      case 'prop':
      case 'state':
      case 'capture':
      case 'context':
        return env.read(e.id);
      case 'derived':
        return call(e.id, [], env);
      case 'call':
        return call(
          e.fn,
          e.args.map((a) => bor(expr(a, env))),
          env
        );
      case 'unary': {
        const not = e.op === 'not';
        return {
          e: { kind: 'unary', op: not ? '!' : '-', expr: expr(e.value, env).e },
          t: not ? 'bool' : 'number',
          owned: true,
        };
      }
      case 'hasValue':
        return { e: rMethod(expr(e.value, env).e, 'is_some'), t: 'bool', owned: true };
      case 'tag': {
        const v = expr(e.value, env);
        const tag: R =
          types.data(v.t)?.kind === 'presence'
            ? {
                kind: 'if',
                cond: rMethod(v.e, 'is_some'),
                then: { stmts: [], tail: rStr('present') },
                else: { stmts: [], tail: rStr('omitted') },
              }
            : rMethod(v.e, 'kind');
        return { e: tag, t: 'text', owned: false };
      }
      case 'field': {
        const v = expr(e.value, env);
        const dt = types.data(v.t)!;
        if (dt.kind === 'presence') {
          const some = rMethod(rMethod(v.e, 'as_ref'), 'unwrap');
          if (copy(dt.value)) return { e: rDeref(some), t: dt.value, owned: true };
          return {
            e: dt.value === 'text' ? rMethod(some, 'as_str') : some,
            t: dt.value,
            owned: false,
          };
        }
        if (dt.kind === 'record') {
          const i = types.index(v.t);
          const j = dt.fields.findIndex((f) => f.name === e.field);
          return member(rField(base(v.e), types.members[i]![j]!), dt.fields[j]!.type, v.owned);
        }
        if (dt.kind === 'tagged') {
          if (e.field === dt.discriminant)
            return { e: rMethod(v.e, 'kind'), t: 'text', owned: false };
          const i = types.index(v.t);
          const known = e.value.kind === 'ref' ? env.narrowed.get(e.value.id) : undefined;
          let j = known ? dt.cases.findIndex((c) => c.tag === known[0]) : -1;
          if (j < 0)
            j = dt.cases.findIndex((c) => {
              const r = types.data(c.payload);
              return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
            });
          const pi = types.index(dt.cases[j]!.payload);
          const rec = types.record(dt.cases[j]!.payload);
          const k = rec.fields.findIndex((f) => f.name === e.field);
          const holder = known?.[1] ?? rMethod(rMethod(v.e, types.getters[i]![j]!), 'unwrap');
          return member(rField(holder, types.members[pi]![k]!), rec.fields[k]!.type);
        }
        return v;
      }
      case 'record': {
        const i = types.index(e.type);
        const dt = types.record(e.type);
        return {
          e: {
            kind: 'struct',
            path: path(types.names[i]!),
            fields: e.fields.map((f) => {
              const field = dt.fields.find((d) => d.name === f.name)!;
              // A text-literal type has one value, its unit struct; the checked text is that.
              const value: R =
                types.data(field.type)?.kind === 'text-literal'
                  ? {
                      kind: 'struct',
                      path: path(types.names[types.index(field.type)]!),
                      fields: [{ name: '_p', value: { kind: 'tuple', items: [] } }],
                    }
                  : own(expr(f.value, env, true));
              return { name: types.members[i]![dt.fields.indexOf(field)]!, value };
            }),
          },
          t: e.type,
          owned: true,
        };
      }
      case 'tagged': {
        const i = types.index(e.type);
        const dt = types.ir.types[i]!;
        if (dt.kind === 'presence')
          return {
            e:
              e.tag === 'omitted'
                ? { kind: 'path', path: path('None', [types.type(dt.value)]) }
                : rCall('Some', [own(expr(e.payload, env, true))]),
            t: e.type,
            owned: true,
          };
        const j = (dt as Extract<typeof dt, { kind: 'tagged' }>).cases.findIndex(
          (c) => c.tag === e.tag
        );
        return {
          e: rCall(`${types.names[i]}::Case${j}`, [own(expr(e.payload, env, true))]),
          t: e.type,
          owned: true,
        };
      }
      case 'list':
        return {
          e: {
            kind: 'macro',
            path: path('vec'),
            brackets: true,
            args: e.items.map((x) => own(expr(x, env, true))),
          },
          t: e.type ?? 'text',
          owned: true,
        };
      case 'cond': {
        const then = expr(e.then, narrow(e.test, true, env), wantOwned);
        const other = expr(e.else, narrow(e.test, false, env), wantOwned);
        const owned = wantOwned || then.owned || other.owned;
        const arm = (v: Val) => ({ stmts: [], tail: owned ? own(v) : bor(v) });
        return {
          e: { kind: 'if', cond: expr(e.test, env).e, then: arm(then), else: arm(other) },
          t: then.t,
          owned,
        };
      }
      case 'bin': {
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
        const r = expr(e.right, env);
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
      case 'capOp': {
        const a = e.args.map((x) => expr(x, env));
        if (e.cap === 'text' && e.op === 'contains')
          return { e: rMethod(str(a[0]!), 'contains', [str(a[1]!)]), t: 'bool', owned: true };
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
      case 'prepared': {
        const slot = env.prepared!.get(e.slot)!;
        // A taken slot owns its operands, and each is read once by its effect.
        return member(rField(slot.e, String(e.index)), slot.operands[e.index]!, true);
      }
    }
  };
  return { expr, narrow, own, bor, str, text };
}
