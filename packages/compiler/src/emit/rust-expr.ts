/**
 * Portable expressions as Rust expressions. A value is either owned (a temporary or a `Copy`
 * scalar) or borrowed (`&str` or `&T`); BehaviorFacts.lastUse decides when a local moves.
 */
import type { Expr, SourceSpan, ValueType } from '../ir.ts';
import type { Expr as R } from './rust-ast.ts';
import { rPath, type RustTypes } from './rust-data.ts';
import { createRustNarrowing } from './rust-expr/narrowing.ts';
import { createRustOwnership } from './rust-expr/ownership.ts';
import { createStoredEvaluator } from './rust-expr/stored.ts';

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
  /** Match arm binding holding the single surviving tag's payload while in scope. */
  readonly payload?: R;
}
export interface RustEnv {
  locals: ReadonlyMap<string, Val>;
  /** Surviving tags per checked local/field path (`"id"` or `"id"."field"`). */
  tags?: ReadonlyMap<string, NarrowedTags>;
  /** Local id bound to `tag(path)` (or an alias of it) -> the discriminated path. */
  discriminants?: ReadonlyMap<string, RustPath>;
  read(id: string): Val;
  lastUse: ReadonlySet<Expr>;
  /** The outcome that ends the enclosing action with a failure; a pure helper has none. */
  fail?(reason: string, source: SourceSpan): R;
  /** The value that a helper with lookups found; its failure ends the enclosing action. */
  found?(result: R): R;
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
  const ownership = createRustOwnership(types, source);
  const narrowing = createRustNarrowing(types);
  const { expr } = createStoredEvaluator({ types, call, lookup, rNumber, ownership, narrowing });
  const { own, pass, read, bor, str, text } = ownership;
  const { narrow, pathOf, discriminant } = narrowing;
  return { expr, narrow, pathOf, discriminant, own, pass, read, bor, str, text };
}
