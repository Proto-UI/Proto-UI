/** CPS task join, suspension and finish lowering for Rust flow. */
import { withRustOrigin, type Expr } from '../rust-ast.ts';
import { rIdent, rMethod, rPath } from '../rust-data.ts';
import { returnStmt } from './statements.ts';
import type {
  FlowLoweringDeps,
  RustFlowContext,
  RustTaskCapture,
  RustTaskJoin,
  TaskFlowCallbacks,
} from './types.ts';
import type { FlowBranch } from '../flow.ts';

export function joinTaskFlow(
  next: Parameters<TaskFlowCallbacks['join']>[0],
  ctx: RustFlowContext,
  emitJoin: Parameters<TaskFlowCallbacks['join']>[3],
  branch: FlowBranch,
  deps: FlowLoweringDeps
): RustTaskJoin {
  const { host, emitTaskSeg, narrowAfterBranch } = deps;
  const task = host.task!;
  const name = `__pui_task_${task.fnIndex}_join_${task.nextSegId()}`;
  const captures: RustTaskCapture[] = next.locals.flatMap((id): RustTaskCapture[] => {
    const local = ctx.locals.get(id);
    if (local) return [{ kind: 'local', id, type: local.t }];
    const slot = ctx.slots.get(id);
    if (slot) return [{ kind: 'slot', id, operands: slot.operands }];
    return [];
  });
  const afterTags = narrowAfterBranch(branch, ctx);
  emitTaskSeg(name, captures, undefined, true, { read: ctx.read, tags: afterTags }, emitJoin);
  return { name, captures };
}

export function suspendTaskAwait(
  s: Parameters<TaskFlowCallbacks['suspend']>[0],
  next: Parameters<TaskFlowCallbacks['suspend']>[1],
  ctx: RustFlowContext,
  resume: Parameters<TaskFlowCallbacks['suspend']>[4],
  deps: FlowLoweringDeps
): void {
  const { host, x, emitTaskSeg, captureType } = deps;
  const task = host.task!;
  const argPaths = s.args.map((a, k) => {
    const name = `ext_arg_${++ctx.seq.n}_${k}`;
    ctx.out.push({
      kind: 'let',
      pat: rIdent(name),
      init: x.own(x.expr(a, ctx, true), task.externParams(s.extern)[k]!),
    });
    return rPath(name);
  });
  type CarryItem = {
    cap: RustTaskCapture;
    varName: string;
    borrowed: boolean;
    init: Expr;
  };
  const carries: CarryItem[] = next.locals.flatMap((id): CarryItem[] => {
    const local = ctx.locals.get(id);
    if (local) {
      return [
        {
          cap: { kind: 'local', id, type: local.t },
          varName: `carry_${++ctx.seq.n}`,
          borrowed: !local.owned,
          init: x.own(local, local.t),
        },
      ];
    }
    const slot = ctx.slots.get(id);
    if (slot) {
      return [
        {
          cap: { kind: 'slot', id, operands: slot.operands },
          varName: `carry_${++ctx.seq.n}`,
          borrowed: false,
          init: rPath(slot.name),
        },
      ];
    }
    return [];
  });
  // Clone borrowed pattern bindings before moving any owned local they borrow from (Rust E0505).
  for (const item of carries) {
    if (item.borrowed)
      ctx.out.push({
        kind: 'let',
        pat: rIdent(item.varName),
        type: captureType(item.cap),
        init: item.init,
      });
  }
  for (const item of carries) {
    if (!item.borrowed)
      ctx.out.push({
        kind: 'let',
        pat: rIdent(item.varName),
        type: captureType(item.cap),
        init: item.init,
      });
  }
  const sid = task.nextSegId();
  const sm = `__pui_task_${task.fnIndex}_seg_${sid}`;
  const awaited = s.binding
    ? { id: s.binding.id, name: `aw_${sid}`, type: s.binding.type }
    : undefined;
  ctx.out.push(
    withRustOrigin(
      returnStmt(
        task.awaiting(
          s.extern,
          argPaths,
          sm,
          carries.map((c) => c.varName),
          awaited?.name
        )
      ),
      s.source,
      s.binding?.name
    )
  );
  emitTaskSeg(
    sm,
    carries.map((c) => c.cap),
    awaited,
    false,
    { read: ctx.read, tags: ctx.tags },
    resume
  );
}

export function finishTaskFlow(
  ctx: RustFlowContext,
  join: Parameters<TaskFlowCallbacks['finish']>[1],
  deps: FlowLoweringDeps
): void {
  const { host, x, captureType } = deps;
  const task = host.task!;
  if (!join) {
    ctx.out.push(returnStmt(task.complete()));
    return;
  }
  // Clone borrowed pattern bindings before moving any owned local they borrow from (Rust E0505).
  const resolved = join.captures.map((cap): Expr => {
    if (cap.kind === 'slot') return rPath(ctx.slots.get(cap.id)!.name);
    const local = ctx.locals.get(cap.id)!;
    if (local.owned) return x.own(local, local.t);
    const name = `join_arg_${++ctx.seq.n}`;
    ctx.out.push({
      kind: 'let',
      pat: rIdent(name),
      type: captureType(cap),
      init: x.own(local, local.t),
    });
    return rPath(name);
  });
  // Detach pending values before borrowing self for the join call.
  for (const w of task.writtenFields) {
    const name = `join_write_${++ctx.seq.n}`;
    ctx.out.push({
      kind: 'let',
      pat: rIdent(name),
      init: rMethod(rPath(`pending_${w.index}`), 'finish'),
    });
    resolved.push(rPath(name));
  }
  ctx.out.push(returnStmt(task.callJoin(join.name, resolved)));
}
