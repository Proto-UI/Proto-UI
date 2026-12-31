/** Value ownership, borrowing, argument passing and place access for Rust expressions. */
import type { SourceSpan, ValueType } from '../../ir.ts';
import { reject } from '../../targets/validate.ts';
import { path, type Expr as R, type Stmt } from '../rust-ast.ts';
import { rBorrow, rCall, rMethod, rStr, type RustTypes } from '../rust-data.ts';
import type { RustExprs, Val } from '../rust-expr.ts';

export interface RustOwnership extends Pick<
  RustExprs,
  'own' | 'pass' | 'read' | 'bor' | 'str' | 'text'
> {
  copy(t: ValueType): boolean;
  member(place: R, t: ValueType, ownedBase?: boolean): Val;
  base(e: R): R;
}

/** Whether `e` can end the enclosing function, as a failed lookup of a part does. */
const leaves = (e: object): boolean =>
  ('kind' in e && (e.kind === 'return' || e.kind === 'try')) ||
  Object.values(e).some((part) => typeof part === 'object' && part !== null && leaves(part));

export function createRustOwnership(types: RustTypes, source: SourceSpan): RustOwnership {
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
  /** The value of a type that `to` also lets be absent. */
  const present = (v: Val, to: ValueType): R | undefined => {
    const inner = types.nullable(to);
    return inner && !types.nullable(v.t) ? rCall('Some', [own(v, inner)]) : undefined;
  };
  const own = (v: Val, to: ValueType): R => {
    const some = present(v, to);
    if (some) return some;
    const { e, t, owned } = v;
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
  const pass = (v: Val, to: ValueType): R => {
    const some = present(v, to);
    return some ? rBorrow(some) : types.isLiteral(to) ? own(v, to) : bor(v);
  };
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
  return { copy, text, own, bor, pass, read, str, member, base };
}
