/** Owned task behavior entry and segment lowering for Rust component bodies. */
import type { RustFlowTaskHost, RustTaskSegment } from '../rust-flow.ts';
import { rustFlow } from '../rust-flow.ts';
import { memberName } from '../rust-names.ts';
import type { RustTaskInfo } from './types.ts';
import type { BodyLoweringContext } from './flow-host.ts';

export function lowerBodyTasks(ctx: BodyLoweringContext): RustTaskInfo[] {
  const {
    body,
    behIdx,
    facts,
    places,
    info,
    host,
    extIdx,
    unit,
    ty,
    env,
    types,
    x,
    flowHost,
    fnInfo,
  } = ctx;
  let segSeq = 0;
  const usedTaskNames = new Set<string>();
  const tasks: RustTaskInfo[] = body.tasks.map((t, ti) => {
    const fnIndex = behIdx.get(t.fn)!;
    const fn = body.behaviors[fnIndex]!;
    const f = facts(t.fn);
    const written = [...f.writes].filter((w) => places.get(w)?.kind === 'f');
    const writtenFields = written.map((w) => {
      const p = places.get(w)!;
      return { index: p.index, type: p.type };
    });
    const staged = new Set(written);
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    const segments: RustTaskSegment[] = [];
    const taskHost: RustFlowTaskHost = {
      fnIndex,
      writtenFields,
      nextSegId: () => ++segSeq,
      complete: (value) => host.taskComplete!(value),
      fail: (failure) => host.taskFail!(failure),
      awaiting: (externId, args, segmentMethod, carryVars, awaitedVar) => {
        const ei = extIdx.get(externId)!;
        const ext = unit.ir.externs[ei]!;
        return host.taskAwait!(
          ei,
          ext.intrinsic,
          ty(ext.binding.type),
          args,
          segmentMethod,
          carryVars,
          awaitedVar
        );
      },
      externParams: (id) => unit.ir.externs[extIdx.get(id)!]!.params.map((p) => p.type),
      callJoin: (joinMethod, args) => host.taskCallJoin!(joinMethod, args),
      initPending: (fieldIndex) => host.taskInitPending!(fieldIndex),
      addSegment: (seg) => segments.push(seg),
    };
    const entryMethod = `__pui_task_${fnIndex}_entry`;
    const base = env('self', f.lastUse, staged);
    rustFlow(types, x, flowHost(observed, staged, taskHost), f, fnInfo, fn.binding.type).taskEntry(
      entryMethod,
      fn.params.map((p) => ({ kind: 'local', id: p.id, type: p.type })),
      fn.body,
      base.read
    );
    return {
      index: ti,
      fnIndex,
      name: memberName(usedTaskNames, fn.binding.name, `__pui_task_${ti}`),
      policy: t.policy,
      retType: fn.binding.type,
      entryMethod,
      writtenFields,
      segments,
    };
  });
  return tasks;
}
