/** Branch lowering for if/else, presence match and tagged-union match in Rust flow. */
import type { ValueType } from '../../ir.ts';
import type { FlowBranch } from '../flow.ts';
import { path, withRustOrigin, type Arm, type Expr } from '../rust-ast.ts';
import { rIdent, rPath } from '../rust-data.ts';
import type { NarrowedTags, RustPath, Val } from '../rust-expr.ts';
import { exprStmt } from './statements.ts';
import type { FlowArmBody, FlowLoweringDeps, RustFlowContext } from './types.ts';

type MatchFlowBranch = Extract<FlowBranch, { kind: 'match' }>;

export function lowerFlowIfBranch(
  s: Extract<FlowBranch, { kind: 'if' }>,
  ctx: RustFlowContext,
  split: boolean,
  arm: FlowArmBody,
  deps: FlowLoweringDeps
): boolean {
  const { x, fork, mergeLive } = deps;
  const thenNarrow = x.narrow(s.test, true, ctx);
  const elseNarrow = x.narrow(s.test, false, ctx);
  const thenCtx = fork(ctx, [], {
    tags: new Map<string, NarrowedTags>(thenNarrow.tags),
  });
  const elseCtx = fork(ctx, [], {
    tags: new Map<string, NarrowedTags>(elseNarrow.tags),
  });
  const left = arm(s.then, thenCtx);
  const right = arm(s.else, elseCtx);
  ctx.out.push(
    withRustOrigin(
      exprStmt({
        kind: 'if',
        cond: x.expr(s.test, ctx).e,
        then: { stmts: thenCtx.out },
        ...(split || s.else.length ? { else: { stmts: elseCtx.out } } : {}),
      }),
      s.source
    )
  );
  const live = [...(left ? [] : [thenCtx]), ...(right ? [] : [elseCtx])];
  if (live.length) mergeLive(ctx, live);
  return !live.length;
}

export function lowerFlowPresenceBranch(
  s: MatchFlowBranch,
  ctx: RustFlowContext,
  subject: Val,
  on: Expr,
  target: RustPath | undefined,
  arm: FlowArmBody,
  deps: FlowLoweringDeps
): boolean {
  const { types, setPathTags, mergeLive, fork } = deps;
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
            e: inner === 'text' ? { kind: 'method', on: bound, name: 'as_str', args: [] } : bound,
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
    withRustOrigin(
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
      }),
      s.source
    )
  );
  const live = [...(left ? [] : [someCtx]), ...(right ? [] : [noneCtx])];
  if (live.length) mergeLive(ctx, live);
  return !live.length;
}

export function lowerFlowTaggedBranch(
  s: MatchFlowBranch,
  ctx: RustFlowContext,
  subject: Val,
  on: Expr,
  target: RustPath | undefined,
  arm: FlowArmBody,
  deps: FlowLoweringDeps
): boolean {
  const { types, setPathTags, mergeLive, fork } = deps;
  const di = types.index(subject.t);
  const dt = types.ir.types[di] as Extract<(typeof types.ir.types)[number], { kind: 'tagged' }>;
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
  ctx.out.push(withRustOrigin(exprStmt({ kind: 'match', on, arms }), s.source));
  if (live.length) mergeLive(ctx, live);
  return !live.length;
}

export function lowerFlowBranch(
  s: FlowBranch,
  ctx: RustFlowContext,
  split: boolean,
  arm: FlowArmBody,
  deps: FlowLoweringDeps
): boolean {
  if (s.kind === 'if') return lowerFlowIfBranch(s, ctx, split, arm, deps);
  const { x } = deps;
  const subject = x.expr(s.value, ctx);
  const on = x.bor(subject);
  const target = x.pathOf(s.value, ctx);
  if (s.mode === 'presence') return lowerFlowPresenceBranch(s, ctx, subject, on, target, arm, deps);
  return lowerFlowTaggedBranch(s, ctx, subject, on, target, arm, deps);
}
