/**
 * Rust statements over the shared checked traversal (`emitFlow`) for synchronous behaviors:
 * pure helpers and directly committed actions. Owned tasks keep their own continuation printer.
 */
import type { Stmt as IrStmt, ValueType } from '../ir.ts';
import type { BehaviorFacts } from '../middle.ts';
import { path, type Arm, type Block, type Expr, type Stmt } from './rust-ast.ts';
import { emitFlow } from './flow.ts';
import type { RustEnv, RustExprs, Val } from './rust-expr.ts';
import { rCall, rIdent, rPath, type RustTypes } from './rust-data.ts';

export type FlowMode = 'pure' | 'direct' | 'value';

export interface RustFlowContext extends RustEnv {
  mode: FlowMode;
  out: Stmt[];
  seq: { n: number };
  labels: ReadonlyMap<string, string>;
}

export interface RustFlowHost {
  /** Storage write of a field; only native storage is admitted, never a staged write. */
  write(field: string, value: Expr): Expr;
  /** Publication of a successful commit of these fields. */
  commit(fields: readonly string[]): Stmt[];
  failure(reason: string, source: IrStmt['source']): Expr;
}

const exprStmt = (expr: Expr): Stmt => ({ kind: 'expr', expr });
export const returnStmt = (value?: Expr): Stmt => exprStmt({ kind: 'return', value });

/** A trailing `return v;` becomes the block's value. */
export function finishBlock(stmts: Stmt[], tail?: Expr): Block {
  const last = stmts.at(-1);
  if (!tail && last?.kind === 'expr' && last.expr.kind === 'return' && last.expr.value)
    return { stmts: stmts.slice(0, -1), tail: last.expr.value };
  return { stmts, tail };
}

export function rustFlow(
  types: RustTypes,
  x: RustExprs,
  host: RustFlowHost,
  facts: BehaviorFacts,
  fn: (id: string) => { phase: string; type: ValueType }
) {
  const outcome = (mode: FlowMode, value: Expr | undefined, failed = false): Expr => {
    if (mode === 'pure') return value ?? { kind: 'tuple', items: [] };
    if (mode === 'value')
      return rCall(`p::ValueCompletion::${failed ? 'Failed' : 'Committed'}`, [
        value ?? { kind: 'tuple', items: [] },
      ]);
    return failed ? rCall('ActionOutcome::Failed', [value!]) : rPath('ActionOutcome::Committed');
  };
  const fork = (ctx: RustFlowContext, out: Stmt[], extra: Partial<RustFlowContext> = {}) => ({
    ...ctx,
    out,
    locals: new Map(ctx.locals),
    narrowed: new Map(ctx.narrowed),
    ...extra,
  });

  const run = (stmts: readonly IrStmt[], initial: RustFlowContext): boolean =>
    emitFlow<RustFlowContext, never>(stmts, initial, {
      leaf: (s, ctx) => {
        const locals = ctx.locals as Map<string, Val>;
        if (s.kind === 'let') {
          const name = `local_${++ctx.seq.n}`;
          ctx.out.push({
            kind: 'let',
            pat: rIdent(name),
            type: types.type(s.binding.type),
            init: x.own(x.expr(s.value, ctx, true)),
          });
          locals.set(s.binding.id, { e: rPath(name), t: s.binding.type, owned: true });
        } else if (s.kind === 'exit') {
          ctx.out.push(exprStmt({ kind: 'break', label: ctx.labels.get(s.label)! }));
        } else if (s.kind === 'set') {
          ctx.out.push(exprStmt(host.write(s.target, x.own(x.expr(s.value, ctx, true)))));
        } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
          const callee = fn(s.fn);
          if (callee.phase !== 'pure' && callee.phase !== 'init')
            throw new Error('an action invocation reached Rust lowering unresolved');
          ctx.out.push(exprStmt(x.expr({ kind: 'call', fn: s.fn, args: s.args }, ctx).e));
        } else if (s.kind === 'commit') {
          if (s.effects.length)
            throw new Error('committed effects are not admitted to Rust lowering');
          ctx.out.push(...host.commit(s.fields));
        } else if (s.kind === 'fail') {
          ctx.out.push(returnStmt(outcome(ctx.mode, host.failure(s.reason, s.source), true)));
        } else if (s.kind === 'return') {
          const value = s.value ? x.own(x.expr(s.value, ctx, true)) : undefined;
          ctx.out.push(returnStmt(outcome(ctx.mode, value)));
        } else {
          throw new Error(`${s.kind} statements are not admitted to Rust lowering`);
        }
      },
      scope: (s, ctx, body) => {
        const label = `scope_${++ctx.seq.n}`;
        const out: Stmt[] = [];
        body(s.body, fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) }));
        ctx.out.push(exprStmt({ kind: 'block', label, block: { stmts: out } }));
        return false;
      },
      branch: (s, ctx, _split, _join, arm) => {
        const sub = (stmts: readonly IrStmt[], extra: Partial<RustFlowContext> = {}) => {
          const out: Stmt[] = [];
          const done = arm(stmts, fork(ctx, out, extra));
          return [out, done] as const;
        };
        if (s.kind === 'if') {
          const known = (truthy: boolean) => ({
            narrowed: new Map(x.narrow(s.test, truthy, ctx).narrowed),
          });
          const [then, left] = sub(s.then, known(true));
          const [other, right] = sub(s.else, known(false));
          ctx.out.push(
            exprStmt({
              kind: 'if',
              cond: x.expr(s.test, ctx).e,
              then: { stmts: then },
              ...(s.else.length ? { else: { stmts: other } } : {}),
            })
          );
          return left && right;
        }
        const subject = x.expr(s.value, ctx);
        const on = x.bor(subject);
        const id = s.value.kind === 'ref' ? s.value.id : undefined;
        if (s.mode === 'presence') {
          const inner = (types.data(subject.t) as { value: ValueType }).value;
          const present = s.cases.find((c) => c.tag === 'present');
          const absent = s.cases.find((c) => c.tag === 'omitted');
          const name = present?.binding ? `local_${++ctx.seq.n}` : undefined;
          const locals = new Map(ctx.locals);
          if (present?.binding) {
            const bound = rPath(name!);
            locals.set(
              present.binding.id,
              types.copy(inner)
                ? { e: { kind: 'unary', op: '*', expr: bound }, t: inner, owned: true }
                : {
                    e:
                      inner === 'text'
                        ? { kind: 'method', on: bound, name: 'as_str', args: [] }
                        : bound,
                    t: inner,
                    owned: false,
                  }
            );
          }
          const narrowed = new Map(ctx.narrowed);
          if (id) narrowed.set(id, ['present']);
          const [some, left] = sub(present?.body ?? [], { locals, narrowed });
          const [none, right] = sub(absent?.body ?? []);
          ctx.out.push(
            exprStmt({
              kind: 'match',
              on,
              arms: [
                {
                  pat: {
                    kind: 'tupleStruct',
                    path: path('Some'),
                    items: [name ? rIdent(name) : { kind: 'wild' }],
                  },
                  body: { kind: 'block', block: { stmts: some } },
                },
                {
                  pat: { kind: 'path', path: path('None') },
                  body: { kind: 'block', block: { stmts: none } },
                },
              ],
            })
          );
          return left && right;
        }
        const di = types.index(subject.t);
        const dt = types.ir.types[di] as Extract<
          (typeof types.ir.types)[number],
          { kind: 'tagged' }
        >;
        const surviving: string[] = [];
        let all = true;
        const arms = s.cases.map((c): Arm => {
          const j = dt.cases.findIndex((d) => d.tag === c.tag);
          const name = `arm_${++ctx.seq.n}`;
          const locals = new Map(ctx.locals);
          const narrowed = new Map(ctx.narrowed);
          if (c.binding)
            locals.set(c.binding.id, { e: rPath(name), t: dt.cases[j]!.payload, owned: false });
          if (id) narrowed.set(id, [c.tag, rPath(name)]);
          const [stmts, done] = sub(c.body, { locals, narrowed });
          if (!done) {
            surviving.push(c.tag);
            all = false;
          }
          return {
            pat: {
              kind: 'tupleStruct' as const,
              path: path(`${types.names[di]}::Case${j}`),
              items: [rIdent(name)],
            },
            body: { kind: 'block' as const, block: { stmts } },
          };
        });
        if (s.cases.length < dt.cases.length) {
          const [stmts, done] = sub([]);
          if (!done) all = false;
          arms.push({ pat: { kind: 'wild' }, body: { kind: 'block', block: { stmts } } });
        }
        ctx.out.push(exprStmt({ kind: 'match', on, arms }));
        if (id && surviving.length === 1 && s.cases.length === dt.cases.length)
          (ctx.narrowed as Map<string, readonly [string, Expr?]>).set(id, [surviving[0]!]);
        return all;
      },
    });

  /** Statements of a behavior body and whether every path ends it. */
  return (
    body: readonly IrStmt[],
    mode: FlowMode,
    env: Omit<RustEnv, 'lastUse'>
  ): { stmts: Stmt[]; terminal: boolean } => {
    const out: Stmt[] = [];
    const terminal = run(body, {
      ...env,
      lastUse: facts.lastUse,
      mode,
      out,
      seq: { n: 0 },
      labels: new Map(),
    });
    return { stmts: out, terminal };
  };
}
