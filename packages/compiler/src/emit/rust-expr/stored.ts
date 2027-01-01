/** Structured IR expression lowering into Rust values and place-stored expressions. */
import type { Expr } from '../../ir.ts';
import { path, type Expr as R } from '../rust-ast.ts';
import { rCall, rField, rMethod, rStr, type RustTypes } from '../rust-data.ts';
import type { RustEnv, RustExprs, Val } from '../rust-expr.ts';
import { storedField, type FieldAccessContext } from './field-access.ts';
import { createLiteralLowering } from './literal.ts';
import type { RustNarrowing } from './narrowing.ts';
import { storedBinary, storedCapabilityOp, type OperatorContext } from './operators.ts';
import type { RustOwnership } from './ownership.ts';

export interface RustStoredContext {
  types: RustTypes;
  call: (fn: string, args: readonly Val[], env: RustEnv) => Val;
  lookup?: (
    e: Extract<Expr, { kind: 'capOp' }>,
    env: RustEnv,
    x: Pick<RustExprs, 'expr' | 'bor' | 'own'>
  ) => Val;
  rNumber: (bits: string) => R;
  ownership: RustOwnership;
  narrowing: RustNarrowing;
}

export interface StoredEvaluator {
  expr(e: Expr, env: RustEnv, wantOwned?: boolean): Val;
  stored(e: Expr, env: RustEnv, wantOwned: boolean): Val;
}

export function createStoredEvaluator(ctx: RustStoredContext): StoredEvaluator {
  const { types, call, lookup, rNumber, ownership, narrowing } = ctx;
  const { copy, own, bor, read, str, member } = ownership;
  const { narrow, pathOf, survivingTags } = narrowing;
  const literal = createLiteralLowering(types, ownership.text, rNumber);
  const expr = (e: Expr, env: RustEnv, wantOwned = false): Val => read(stored(e, env, wantOwned));
  const fieldCtx: FieldAccessContext = {
    types,
    expr,
    read,
    own,
    copy,
    member,
    base: ownership.base,
    pathOf,
    survivingTags,
  };
  const opCtx: OperatorContext = { types, expr, narrow, str, copy, bor, own, lookup };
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
      case 'field':
        return storedField(e, env, fieldCtx);
      case 'record': {
        const i = types.index(e.type);
        const dt = types.record(e.type);
        return {
          e: {
            kind: 'struct',
            path: path(types.names[i]!),
            fields: [
              ...e.fields.map((f) => {
                const field = dt.fields.find((d) => d.name === f.name)!;
                const given = expr(f.value, env, true);
                const value = f.omitAbsent
                  ? given.owned
                    ? given.e
                    : rMethod(given.e, 'clone')
                  : own(given, field.type);
                return {
                  name: types.members[i]![dt.fields.indexOf(field)]!,
                  value: field.optional && !f.omitAbsent ? rCall('Some', [value]) : value,
                };
              }),
              ...dt.fields.flatMap((field, j) =>
                e.fields.some((f) => f.name === field.name)
                  ? []
                  : [
                      {
                        name: types.members[i]![j]!,
                        value: { kind: 'path', path: path('None') } as R,
                      },
                    ]
              ),
            ],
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
        const t = types.nullable(other.t) ? other.t : then.t;
        const mixed = types.nullable(then.t) !== types.nullable(other.t);
        const owned = wantOwned || then.owned || other.owned || mixed;
        const arm = (v: Val) => ({ stmts: [], tail: owned ? own(v, mixed ? t : v.t) : bor(v) });
        return {
          e: { kind: 'if', cond: expr(e.test, env).e, then: arm(then), else: arm(other) },
          t,
          owned,
        };
      }
      case 'bin':
        return storedBinary(e, env, opCtx);
      case 'capOp':
        return storedCapabilityOp(e, env, opCtx);
      case 'prepared': {
        const slot = env.prepared!.get(e.slot)!;
        // A taken slot owns its operands, and each is read once by its effect.
        return member(rField(slot.e, String(e.index)), slot.operands[e.index]!, true);
      }
    }
  };
  return { expr, stored };
}
