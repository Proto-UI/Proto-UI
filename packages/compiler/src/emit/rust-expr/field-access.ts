/** Field projection on presence, record and tagged values lowered to Rust. */
import type { DataType, Expr, ValueType } from '../../ir.ts';
import { path, type Arm, type Expr as R } from '../rust-ast.ts';
import { rBorrow, rDeref, rField, rIdent, rMethod, rPath, type RustTypes } from '../rust-data.ts';
import type { RustEnv, RustPath, Val } from '../rust-expr.ts';

export interface FieldAccessContext {
  types: RustTypes;
  expr(e: Expr, env: RustEnv, wantOwned?: boolean): Val;
  read(v: Val): Val;
  own(v: Val, to: ValueType): R;
  copy(t: ValueType): boolean;
  member(place: R, t: ValueType, ownedBase?: boolean): Val;
  base(e: R): R;
  pathOf(e: Expr, env: RustEnv): RustPath | undefined;
  survivingTags(
    key: string,
    dt: Extract<DataType, { kind: 'tagged' }>,
    env: RustEnv
  ): ReadonlySet<string>;
}

export function storedField(
  e: Extract<Expr, { kind: 'field' }>,
  env: RustEnv,
  ctx: FieldAccessContext
): Val {
  const { types, expr, read, own, copy, member, base, pathOf, survivingTags } = ctx;
  const v = expr(e.value, env);
  const dt = types.data(v.t)!;
  if (dt.kind === 'presence' || dt.kind === 'nullable') {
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
    const place = rField(base(v.e), types.members[i]![j]!);
    const { type, optional } = dt.fields[j]!;
    // Only a fallback or a spread reads a field that can be missing, and takes its `Option`.
    if (optional) return { e: v.owned ? place : rBorrow(place), t: type, owned: v.owned };
    return member(place, type, v.owned);
  }
  if (dt.kind === 'tagged') {
    if (e.field === dt.discriminant) return { e: rMethod(v.e, 'kind'), t: 'text', owned: false };
    const i = types.index(v.t);
    const info = pathOf(e.value, env);
    const surviving = info ? survivingTags(info.key, dt, env) : new Set(dt.cases.map((c) => c.tag));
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
      const entry = info ? env.tags?.get(info.key) : undefined;
      const holder =
        entry?.payload && entry.tags.size === 1 && entry.tags.has(c.tag)
          ? entry.payload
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
