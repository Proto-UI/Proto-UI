/**
 * Portable expressions as Rust expressions. A value is either owned (a temporary or a `Copy`
 * scalar) or borrowed (`&str` or `&T`); BehaviorFacts.lastUse decides when a local moves.
 */
import type { BinOp, DataType, Expr, LiteralValue, SourceSpan, ValueType } from '../ir.ts';
import { reject } from '../targets/validate.ts';
import { path, type Arm, type Expr as R, type Stmt } from './rust-ast.ts';
import {
  rBin,
  rBorrow,
  rCall,
  rDeref,
  rField,
  rIdent,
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
export interface RustPath {
  readonly key: string;
  readonly root: string;
  readonly type: ValueType;
}
export interface NarrowedTags {
  readonly path: RustPath;
  readonly tags: ReadonlySet<string>;
}
export interface RustEnv {
  locals: ReadonlyMap<string, Val>;
  /** Tag known on a path, and the arm binding that holds its payload while in scope. */
  narrowed: ReadonlyMap<string, readonly [tag: string, payload?: R]>;
  /** Surviving tags per checked local/field path (`"id"` or `"id"."field"`). */
  tags?: ReadonlyMap<string, NarrowedTags>;
  /** Local id bound to `tag(path)` (or an alias of it) -> the discriminated path. */
  discriminants?: ReadonlyMap<string, RustPath>;
  read(id: string): Val;
  lastUse: ReadonlySet<Expr>;
  /** The outcome that ends the enclosing action with a failure; a pure helper has none. */
  fail?(reason: string, source: SourceSpan): R;
  /** Operands of a taken effect slot while its guarded effect is delivered. */
  prepared?: ReadonlyMap<string, { e: R; operands: readonly ValueType[] }>;
}
export interface RustExprs {
  expr(e: Expr, env: RustEnv, wantOwned?: boolean): Val;
  narrow(test: Expr, truthy: boolean, env: RustEnv): RustEnv;
  pathOf(e: Expr, env: RustEnv): RustPath | undefined;
  discriminant(e: Expr, env: RustEnv): RustPath | undefined;
  /** An owned value for a place of type `to`. */
  own(v: Val, to: ValueType): R;
  /** An argument for a parameter of type `to`. */
  pass(v: Val, to: ValueType): R;
  /** The value of a literal type, read as its text. */
  read(v: Val): Val;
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

/** Whether `e` can end the enclosing function, as a failed lookup of a part does. */
const leaves = (e: object): boolean =>
  ('kind' in e && e.kind === 'return') ||
  Object.values(e).some((part) => typeof part === 'object' && part !== null && leaves(part));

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
  call: (fn: string, args: readonly Val[], env: RustEnv) => Val,
  lookup?: (
    e: Extract<Expr, { kind: 'capOp' }>,
    env: RustEnv,
    x: Pick<RustExprs, 'expr' | 'bor' | 'own'>
  ) => Val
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
  const own = ({ e, t, owned }: Val, to: ValueType): R => {
    if (types.isLiteral(to)) {
      const only: R = { kind: 'path', path: path(types.names[types.index(to)]!) };
      if (!leaves(e)) return only;
      const run: Stmt = { kind: 'let', pat: { kind: 'wild' }, init: e };
      return { kind: 'block', block: { stmts: [run], tail: only } };
    }
    if (owned || copy(t)) return e;
    return t === 'text' ? rCall('String::from', [e]) : rMethod(e, 'clone');
  };
  const bor = ({ e, t, owned }: Val): R =>
    copy(t) || !owned ? e : t === 'text' ? rMethod(e, 'as_str') : rBorrow(e);
  const pass = (v: Val, to: ValueType): R => (types.isLiteral(to) ? own(v, to) : bor(v));
  const read = (v: Val): Val =>
    types.isLiteral(v.t)
      ? {
          e: rMethod(v.e.kind === 'unary' && v.e.op === '*' ? v.e.expr : v.e, 'as_str'),
          t: 'text',
          owned: false,
        }
      : v;
  const str = ({ e, owned }: Val): R => (owned ? rMethod(e, 'as_str') : e);
  /** A member of a place: an owned base moves it out, else it is borrowed. */
  const member = (place: R, t: ValueType, ownedBase = false): Val =>
    copy(t) || ownedBase
      ? { e: place, t, owned: true }
      : { e: t === 'text' ? rMethod(place, 'as_str') : rBorrow(place), t, owned: false };
  /** Field access needs no explicit borrow of its base. */
  const base = (e: R): R => (e.kind === 'unary' && e.op === '&' ? e.expr : e);

  const literal = (lit: LiteralValue): Val => {
    if (lit.kind === 'unit') return { e: { kind: 'tuple', items: [] }, t: 'unit', owned: true };
    if (lit.kind === 'bool')
      return { e: { kind: 'bool', value: lit.value }, t: 'bool', owned: true };
    if (lit.kind === 'number') return { e: rNumber(lit.bits), t: 'number', owned: true };
    if (lit.kind === 'text') return { e: text(lit.value), t: 'text', owned: false };
    if (lit.kind === 'numbers') {
      const listIdx = types.ir.types.findIndex((dt) => dt.kind === 'number-list');
      return {
        e: {
          kind: 'macro',
          path: path('vec'),
          brackets: true,
          args: lit.values.map((bits) => rNumber(bits)),
        },
        t: listIdx >= 0 ? `data:${listIdx}` : 'number',
        owned: true,
      };
    }
    const tokens = rType('Str');
    const listIdx =
      lit.kind === 'texts' ? types.ir.types.findIndex((dt) => dt.kind === 'text-list') : -1;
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
      t: lit.kind === 'texts' && listIdx >= 0 ? `data:${listIdx}` : 'tokens',
      owned: true,
    };
  };

  const declaredTags = (type: ValueType): readonly string[] => {
    const dt = types.data(type);
    return dt?.kind === 'presence'
      ? ['omitted', 'present']
      : dt?.kind === 'tagged'
        ? dt.cases.map((c) => c.tag)
        : [];
  };

  const survivingTags = (
    key: string,
    dt: Extract<DataType, { kind: 'tagged' }>,
    env: RustEnv,
    rawId?: string
  ): ReadonlySet<string> => {
    const entry = env.tags?.get(key);
    if (entry) return entry.tags;
    const legacy = env.narrowed.get(key) ?? (rawId ? env.narrowed.get(rawId) : undefined);
    if (legacy) return new Set([legacy[0]]);
    return new Set(dt.cases.map((c) => c.tag));
  };

  const pathOf = (e: Expr, env: RustEnv): RustPath | undefined => {
    if (e.kind === 'ref') {
      const local = env.locals.get(e.id);
      return local ? { key: JSON.stringify(e.id), root: e.id, type: local.t } : undefined;
    }
    if (e.kind !== 'field') return undefined;
    const parent = pathOf(e.value, env);
    if (!parent) return undefined;
    const dt = types.data(parent.type);
    let type: ValueType | undefined;
    if (dt?.kind === 'record') {
      type = dt.fields.find((f) => f.name === e.field)?.type;
    } else if (dt?.kind === 'presence' && e.field === 'value') {
      type = dt.value;
    } else if (dt?.kind === 'tagged') {
      if (e.field === dt.discriminant) {
        type = 'text';
      } else {
        const surviving = survivingTags(
          parent.key,
          dt,
          env,
          e.value.kind === 'ref' ? e.value.id : undefined
        );
        const first = dt.cases.find((c) => {
          if (!surviving.has(c.tag)) return false;
          const r = types.data(c.payload);
          return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
        });
        const rec = first ? types.data(first.payload) : undefined;
        if (rec?.kind === 'record') type = rec.fields.find((f) => f.name === e.field)?.type;
      }
    }
    return type
      ? { key: `${parent.key}.${JSON.stringify(e.field)}`, root: parent.root, type }
      : undefined;
  };

  const discriminant = (e: Expr, env: RustEnv): RustPath | undefined => {
    if (e.kind === 'tag') return pathOf(e.value, env);
    if (e.kind === 'ref') return env.discriminants?.get(e.id);
    if (e.kind === 'field') {
      const parent = pathOf(e.value, env);
      const dt = parent ? types.data(parent.type) : undefined;
      if (parent && dt?.kind === 'tagged' && e.field === dt.discriminant) return parent;
    }
    return undefined;
  };

  const refine = (env: RustEnv, target: RustPath, tag: string, equals: boolean): RustEnv => {
    const declared = declaredTags(target.type);
    if (!declared.length) return env;
    const rawKey = target.key === JSON.stringify(target.root) ? target.root : undefined;
    const existing = env.tags?.get(target.key)?.tags;
    const legacy = env.narrowed.get(target.key) ?? (rawKey ? env.narrowed.get(rawKey) : undefined);
    const current = existing ?? (legacy ? new Set([legacy[0]]) : new Set(declared));
    const next = new Set([...current].filter((item) => (item === tag) === equals));
    const tags = new Map<string, NarrowedTags>(env.tags).set(target.key, {
      path: target,
      tags: next,
    });
    const narrowed = new Map(env.narrowed);
    if (next.size === 1) {
      const [only] = next;
      const prev = narrowed.get(target.key) ?? (rawKey ? narrowed.get(rawKey) : undefined);
      narrowed.set(target.key, prev?.[0] === only && prev[1] ? [only!, prev[1]] : [only!]);
    } else {
      narrowed.delete(target.key);
      if (rawKey) narrowed.delete(rawKey);
    }
    return { ...env, tags, narrowed };
  };

  const narrow = (test: Expr, truthy: boolean, env: RustEnv): RustEnv => {
    if (test.kind === 'unary' && test.op === 'not') return narrow(test.value, !truthy, env);
    if (test.kind === 'bin' && ((test.op === 'and' && truthy) || (test.op === 'or' && !truthy)))
      return narrow(test.right, truthy, narrow(test.left, truthy, env));
    if (test.kind === 'hasValue') {
      const target = pathOf(test.value, env);
      return target ? refine(env, target, 'present', truthy) : env;
    }
    if (test.kind === 'bin' && (test.op === 'eq' || test.op === 'neq')) {
      const left = discriminant(test.left, env);
      const right = discriminant(test.right, env);
      const target = left ?? right;
      const literal = left ? test.right : test.left;
      if (target && literal.kind === 'lit' && literal.value.kind === 'text')
        return refine(env, target, literal.value.value, (test.op === 'eq') === truthy);
    }
    return env;
  };

  const expr = (e: Expr, env: RustEnv, wantOwned = false): Val => read(stored(e, env, wantOwned));
  /** The value as its place holds it. */
  const stored = (e: Expr, env: RustEnv, wantOwned: boolean): Val => {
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
          e.args.map((a) => expr(a, env)),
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
          if (v.owned) return { e: rMethod(v.e, 'unwrap'), t: dt.value, owned: true };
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
          const info = pathOf(e.value, env);
          const rawId = e.value.kind === 'ref' ? e.value.id : undefined;
          const surviving = info
            ? survivingTags(info.key, dt, env, rawId)
            : new Set(dt.cases.map((c) => c.tag));
          let possible = dt.cases
            .map((c, j): readonly [typeof c, number] => [c, j])
            .filter(([c]) => {
              if (!surviving.has(c.tag)) return false;
              const r = types.data(c.payload);
              return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
            });
          if (!possible.length) {
            const j = dt.cases.findIndex((c) => {
              const r = types.data(c.payload);
              return r?.kind === 'record' && r.fields.some((f) => f.name === e.field);
            });
            if (j >= 0) possible = [[dt.cases[j]!, j]];
          }
          const fieldAt = (j: number) => {
            const pi = types.index(dt.cases[j]!.payload);
            const rec = types.record(dt.cases[j]!.payload);
            const k = rec.fields.findIndex((f) => f.name === e.field);
            return [types.members[pi]![k]!, rec.fields[k]!.type] as const;
          };
          const [firstMember, fieldType] = fieldAt(possible[0]![1]);
          if (possible.length === 1 && (!v.owned || copy(fieldType))) {
            const [c, j] = possible[0]!;
            const bound =
              (info ? env.narrowed.get(info.key) : undefined) ??
              (rawId ? env.narrowed.get(rawId) : undefined);
            const holder =
              bound?.[0] === c.tag && bound[1]
                ? bound[1]
                : rMethod(rMethod(v.e, types.getters[i]![j]!), 'unwrap');
            return member(rField(holder, firstMember), fieldType);
          }
          const arms: Arm[] = possible.map(([, j]) => {
            const [memberName, ft] = fieldAt(j);
            return {
              pat: {
                kind: 'tupleStruct',
                path: path(`${types.names[i]}::Case${j}`),
                items: [rIdent('p')],
              },
              body: ((value) => (v.owned ? own(value, value.t) : value.e))(
                read(member(rField(rPath('p'), memberName), ft, v.owned))
              ),
            };
          });
          if (possible.length < dt.cases.length) {
            arms.push({
              pat: { kind: 'wild' },
              body: { kind: 'macro', path: path('unreachable'), args: [] },
            });
          }
          const t = types.isLiteral(fieldType) ? 'text' : fieldType;
          return { e: { kind: 'match', on: v.e, arms }, t, owned: copy(t) || v.owned };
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
              const value = own(expr(f.value, env, true), field.type);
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
                : rCall('Some', [own(expr(e.payload, env, true), dt.value)]),
            t: e.type,
            owned: true,
          };
        const { cases } = dt as Extract<typeof dt, { kind: 'tagged' }>;
        const j = cases.findIndex((c) => c.tag === e.tag);
        return {
          e: rCall(`${types.names[i]}::Case${j}`, [
            own(expr(e.payload, env, true), cases[j]!.payload),
          ]),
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
            args: e.items.map((x) => expr(x, env, true)).map((v) => own(v, v.t)),
          },
          t: e.type ?? 'text',
          owned: true,
        };
      case 'cond': {
        const then = expr(e.then, narrow(e.test, true, env), wantOwned);
        const other = expr(e.else, narrow(e.test, false, env), wantOwned);
        const owned = wantOwned || then.owned || other.owned;
        const arm = (v: Val) => ({ stmts: [], tail: owned ? own(v, v.t) : bor(v) });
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
        const r = expr(
          e.right,
          e.op === 'and'
            ? narrow(e.left, true, env)
            : e.op === 'or'
              ? narrow(e.left, false, env)
              : env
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
      case 'capOp': {
        if (e.cap === 'anatomy' && lookup) return lookup(e, env, { expr, bor, own });
        const a = e.args.map((x) => expr(x, env));
        if (e.cap === 'text' && e.op === 'contains')
          return { e: rMethod(str(a[0]!), 'contains', [str(a[1]!)]), t: 'bool', owned: true };
        if (e.cap === 'text' && e.op === 'fromNumber')
          return { e: rCall('p::format_number', [a[0]!.e]), t: 'text', owned: true };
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
  return { expr, narrow, pathOf, discriminant, own, pass, read, bor, str, text };
}
