/**
 * Rust statements over the shared checked traversal (`emitFlow`) for synchronous behaviors:
 * pure helpers and directly committed actions. Owned tasks keep their own continuation printer.
 */
import type { CommitEffect, Stmt as IrStmt, ValueType } from '../ir.ts';
import type { BehaviorFacts } from '../middle.ts';
import { path, type Arm, type Block, type Expr, type Stmt } from './rust-ast.ts';
import { emitFlow } from './flow.ts';
import type { NarrowedTags, RustEnv, RustExprs, RustPath, Val } from './rust-expr.ts';
import { rCall, rIdent, rPath, type RustTypes } from './rust-data.ts';

export type FlowMode = 'pure' | 'direct' | 'value';

export interface RustFlowContext extends RustEnv {
  mode: FlowMode;
  out: Stmt[];
  seq: { n: number };
  labels: ReadonlyMap<string, string>;
  /** Effect slots declared so far: their local name and operand types. */
  slots: Map<string, { name: string; operands: readonly ValueType[] }>;
}

export interface RustFlowHost {
  /** Storage write of a field, to native storage or to its staged value. */
  write(field: string, value: Expr): Expr;
  /** Publication of a successful commit of these fields, then its delivered effects. */
  commit(fields: readonly string[], effects: Stmt[]): Stmt[];
  /** Delivery of a signal with its owned value. */
  emit(signal: string, value: Expr): Stmt;
  /** Terminal outcome for a directly committed action that completes successfully. */
  committed(): Expr;
  /** Terminal outcome for a directly committed action that reports a failure. */
  failed(reason: Expr): Expr;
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
    return failed ? host.failed(value!) : host.committed();
  };
  const declaredTags = (type: ValueType): readonly string[] => {
    const dt = types.data(type);
    return dt?.kind === 'presence'
      ? ['omitted', 'present']
      : dt?.kind === 'tagged'
        ? dt.cases.map((c) => c.tag)
        : [];
  };
  const fork = (
    ctx: RustFlowContext,
    out: Stmt[],
    extra: Partial<RustFlowContext> = {}
  ): RustFlowContext => ({
    ...ctx,
    out,
    locals: new Map(ctx.locals),
    narrowed: new Map(ctx.narrowed),
    tags: new Map<string, NarrowedTags>(ctx.tags),
    discriminants: new Map<string, RustPath>(ctx.discriminants),
    ...extra,
  });
  const setPathTags = (
    ctx: RustFlowContext,
    target: RustPath,
    tags: ReadonlySet<string>,
    payload?: Expr
  ): void => {
    const tagsMap = ctx.tags as Map<string, NarrowedTags>;
    const narrowedMap = ctx.narrowed as Map<string, readonly [string, Expr?]>;
    tagsMap.set(target.key, { path: target, tags });
    if (tags.size === 1) {
      const [only] = tags;
      const prev = narrowedMap.get(target.key);
      const kept = payload ?? (prev?.[0] === only ? prev[1] : undefined);
      narrowedMap.set(target.key, kept ? [only!, kept] : [only!]);
    } else {
      narrowedMap.delete(target.key);
    }
  };
  const mergeLive = (ctx: RustFlowContext, live: readonly RustFlowContext[]): void => {
    const keys = new Set<string>([
      ...(ctx.tags?.keys() ?? []),
      ...live.flatMap((b) => [...(b.tags?.keys() ?? [])]),
    ]);
    const outTags = ctx.tags as Map<string, NarrowedTags>;
    const outNarrowed = ctx.narrowed as Map<string, readonly [string, Expr?]>;
    for (const key of keys) {
      const entries = [ctx.tags?.get(key), ...live.map((b) => b.tags?.get(key))].filter(
        (entry): entry is NarrowedTags => entry !== undefined && ctx.locals.has(entry.path.root)
      );
      const first = entries[0];
      if (!first || entries.some((e) => e.path.type !== first.path.type)) {
        outTags.delete(key);
        outNarrowed.delete(key);
        continue;
      }
      const declared = declaredTags(first.path.type);
      if (!declared.length) continue;
      const union = new Set(live.flatMap((b) => [...(b.tags?.get(key)?.tags ?? declared)]));
      outTags.set(key, { path: first.path, tags: union });
      if (union.size === 1) {
        const [only] = union;
        if (outNarrowed.get(key)?.[0] !== only) outNarrowed.set(key, [only!]);
      } else {
        outNarrowed.delete(key);
      }
    }
  };
  const scopeExits = new Map<string, RustFlowContext[]>();

  /** One committed effect, after its publication; a guarded one only when its slot was filled. */
  const effect = (e: CommitEffect, ctx: RustFlowContext): Stmt => {
    if (e.kind !== 'emit') throw new Error(`${e.effect} effects are not admitted to Rust lowering`);
    if (!e.guard) return host.emit(e.target, x.own(x.expr(e.value, ctx, true)));
    const slot = ctx.slots.get(e.guard)!;
    const held = `prepared_${++ctx.seq.n}`;
    const prepared = new Map(ctx.prepared).set(e.guard, {
      e: rPath(held),
      operands: slot.operands,
    });
    return exprStmt({
      kind: 'if',
      cond: {
        kind: 'let',
        pat: { kind: 'tupleStruct', path: path('Some'), items: [rIdent(held)] },
        expr: { kind: 'method', on: rPath(slot.name), name: 'take', args: [] },
      },
      then: { stmts: [host.emit(e.target, x.own(x.expr(e.value, { ...ctx, prepared }, true)))] },
    });
  };
  const run = (stmts: readonly IrStmt[], initial: RustFlowContext): boolean =>
    emitFlow<RustFlowContext, never>(stmts, initial, {
      leaf: (s, ctx) => {
        const locals = ctx.locals as Map<string, Val>;
        if (s.kind === 'let') {
          const name = `local_${++ctx.seq.n}`;
          const disc = x.discriminant(s.value, ctx);
          const v = x.expr(s.value, ctx, true);
          // A text-literal value read as text is its text.
          const init =
            s.binding.type === 'text' && types.data(v.t)?.kind === 'text-literal'
              ? rCall('String::from', [{ kind: 'method', on: v.e, name: 'as_str', args: [] }])
              : x.own(v);
          ctx.out.push({ kind: 'let', pat: rIdent(name), type: types.type(s.binding.type), init });
          locals.set(s.binding.id, { e: rPath(name), t: s.binding.type, owned: true });
          const discs = ctx.discriminants as Map<string, RustPath>;
          if (disc) discs.set(s.binding.id, disc);
          else discs.delete(s.binding.id);
        } else if (s.kind === 'effect-slot') {
          const name = `effect_${++ctx.seq.n}`;
          ctx.slots.set(s.id, { name, operands: s.operands });
          ctx.out.push({
            kind: 'let',
            pat: rIdent(name, true),
            type: {
              kind: 'path',
              path: path('Option', [
                { kind: 'tuple', items: s.operands.map((t) => types.type(t)) },
              ]),
            },
            init: rPath('None'),
          });
        } else if (s.kind === 'prepare') {
          const values = s.values.map((v) => x.own(x.expr(v, ctx, true)));
          ctx.out.push(
            exprStmt({
              kind: 'binary',
              op: '=',
              left: rPath(ctx.slots.get(s.slot)!.name),
              right: rCall('Some', [{ kind: 'tuple', items: values }]),
            })
          );
        } else if (s.kind === 'exit') {
          scopeExits.get(s.label)?.push(fork(ctx, []));
          ctx.out.push(exprStmt({ kind: 'break', label: ctx.labels.get(s.label)! }));
        } else if (s.kind === 'set') {
          ctx.out.push(exprStmt(host.write(s.target, x.own(x.expr(s.value, ctx, true)))));
        } else if (s.kind === 'call' && (!s.effect || s.effect === 'invoke')) {
          const callee = fn(s.fn);
          if (callee.phase !== 'pure' && callee.phase !== 'init')
            throw new Error('an action invocation reached Rust lowering unresolved');
          ctx.out.push(exprStmt(x.expr({ kind: 'call', fn: s.fn, args: s.args }, ctx).e));
        } else if (s.kind === 'commit') {
          ctx.out.push(
            ...host.commit(
              s.fields,
              s.effects.map((e) => effect(e, ctx))
            )
          );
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
        const exits: RustFlowContext[] = [];
        scopeExits.set(s.label, exits);
        const inner = fork(ctx, out, { labels: new Map(ctx.labels).set(s.label, label) });
        let done: boolean;
        try {
          done = body(s.body, inner);
        } finally {
          scopeExits.delete(s.label);
        }
        ctx.out.push(exprStmt({ kind: 'block', label, block: { stmts: out } }));
        const live = [...exits, ...(done ? [] : [inner])];
        if (live.length) mergeLive(ctx, live);
        return !live.length;
      },
      branch: (s, ctx, _split, _join, arm) => {
        if (s.kind === 'if') {
          const thenNarrow = x.narrow(s.test, true, ctx);
          const elseNarrow = x.narrow(s.test, false, ctx);
          const thenCtx = fork(ctx, [], {
            narrowed: new Map(thenNarrow.narrowed),
            tags: new Map<string, NarrowedTags>(thenNarrow.tags),
          });
          const elseCtx = fork(ctx, [], {
            narrowed: new Map(elseNarrow.narrowed),
            tags: new Map<string, NarrowedTags>(elseNarrow.tags),
          });
          const left = arm(s.then, thenCtx);
          const right = arm(s.else, elseCtx);
          ctx.out.push(
            exprStmt({
              kind: 'if',
              cond: x.expr(s.test, ctx).e,
              then: { stmts: thenCtx.out },
              ...(s.else.length ? { else: { stmts: elseCtx.out } } : {}),
            })
          );
          const live = [...(left ? [] : [thenCtx]), ...(right ? [] : [elseCtx])];
          if (live.length) mergeLive(ctx, live);
          return !live.length;
        }
        const subject = x.expr(s.value, ctx);
        const on = x.bor(subject);
        const target = x.pathOf(s.value, ctx);
        if (s.mode === 'presence') {
          const inner = (types.data(subject.t) as { value: ValueType }).value;
          const present = s.cases.find((c) => c.tag === 'present');
          const absent = s.cases.find((c) => c.tag === 'omitted');
          const name = present?.binding ? `local_${++ctx.seq.n}` : undefined;
          const someCtx = fork(ctx, []);
          if (present?.binding) {
            const bound = rPath(name!);
            (someCtx.locals as Map<string, Val>).set(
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
          const noneCtx = fork(ctx, []);
          if (target) {
            setPathTags(someCtx, target, new Set(['present']));
            setPathTags(noneCtx, target, new Set(['omitted']));
          }
          const left = arm(present?.body ?? [], someCtx);
          const right = arm(absent?.body ?? [], noneCtx);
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
                  body: { kind: 'block', block: { stmts: someCtx.out } },
                },
                {
                  pat: { kind: 'path', path: path('None') },
                  body: { kind: 'block', block: { stmts: noneCtx.out } },
                },
              ],
            })
          );
          const live = [...(left ? [] : [someCtx]), ...(right ? [] : [noneCtx])];
          if (live.length) mergeLive(ctx, live);
          return !live.length;
        }
        const di = types.index(subject.t);
        const dt = types.ir.types[di] as Extract<
          (typeof types.ir.types)[number],
          { kind: 'tagged' }
        >;
        const live: RustFlowContext[] = [];
        const arms: Arm[] = s.cases.map((c) => {
          const j = dt.cases.findIndex((d) => d.tag === c.tag);
          const name = `arm_${++ctx.seq.n}`;
          const armCtx = fork(ctx, []);
          if (c.binding)
            (armCtx.locals as Map<string, Val>).set(c.binding.id, {
              e: rPath(name),
              t: dt.cases[j]!.payload,
              owned: false,
            });
          if (target) setPathTags(armCtx, target, new Set([c.tag]), rPath(name));
          if (!arm(c.body, armCtx)) live.push(armCtx);
          return {
            pat: {
              kind: 'tupleStruct',
              path: path(`${types.names[di]}::Case${j}`),
              items: [rIdent(name)],
            },
            body: { kind: 'block', block: { stmts: armCtx.out } },
          };
        });
        if (s.cases.length < dt.cases.length) {
          const wildCtx = fork(ctx, []);
          if (target) {
            const handled = new Set(s.cases.map((c) => c.tag));
            const current = ctx.tags?.get(target.key)?.tags ?? new Set(dt.cases.map((d) => d.tag));
            const unmatched = new Set([...current].filter((tag) => !handled.has(tag)));
            setPathTags(wildCtx, target, unmatched);
          }
          if (!arm([], wildCtx)) live.push(wildCtx);
          arms.push({
            pat: { kind: 'wild' },
            body: { kind: 'block', block: { stmts: wildCtx.out } },
          });
        }
        ctx.out.push(exprStmt({ kind: 'match', on, arms }));
        if (live.length) mergeLive(ctx, live);
        return !live.length;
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
      locals: new Map(env.locals),
      narrowed: new Map(env.narrowed),
      tags: new Map<string, NarrowedTags>(env.tags),
      discriminants: new Map<string, RustPath>(env.discriminants),
      lastUse: facts.lastUse,
      mode,
      out,
      seq: { n: 0 },
      labels: new Map(),
      slots: new Map(),
    });
    return { stmts: out, terminal };
  };
}
