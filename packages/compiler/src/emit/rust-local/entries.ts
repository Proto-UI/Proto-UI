/** Private entry memoization and behavior-entry lowering for Rust component bodies. */
import { capabilityActionIds, viewNodes } from '../../ir.ts';
import { rBorrow, rCall, rIdent, rMethod, rPath } from '../rust-data.ts';
import { argument } from '../rust-names.ts';
import { finishBlock, type FlowMode } from '../rust-flow.ts';
import type { RustAction, RustEntry } from './types.ts';
import type { BodyLoweringContext } from './flow-host.ts';
import type { Stmt } from '../rust-ast.ts';
import type { Val } from '../rust-expr.ts';

export function lowerBodyEntries(ctx: BodyLoweringContext) {
  const {
    beh,
    facts,
    info,
    places,
    storage,
    copy,
    env,
    lowerFlow,
    ty,
    host,
    body,
    actionIds,
    behIdx,
  } = ctx;
  const lowered = new Map<number, RustEntry>();
  const entry = (id: string): RustEntry => {
    const index = behIdx.get(id)!;
    let e = lowered.get(index);
    if (!e) lowered.set(index, (e = lowerEntry(id, index)));
    return e;
  };
  const lowerEntry = (id: string, index: number): RustEntry => {
    const fn = beh(id),
      f = facts(id);
    const observed = new Set([...f.writes].filter((w) => info.viewReads.has(w)));
    // Staged writes become visible at their commit only; otherwise the previous values of
    // observed fields decide the repaint.
    const written = [...f.writes].filter((w) => places.get(w)?.kind === 'f');
    const staged = new Set(f.execution.stageWrites ? written : []);
    const prev: Stmt[] = staged.size
      ? written.map((w) => ({
          kind: 'let',
          pat: rIdent(`pending_${places.get(w)!.index}`, true),
          init: rCall('p::PendingWrite::new', [rBorrow(storage(w, 'self'))]),
        }))
      : [...observed].map((w) => {
          const p = places.get(w)!;
          const current = storage(w, 'self');
          return {
            kind: 'let',
            pat: rIdent(`__prev_${p.index}`),
            init: copy(p.type) ? current : rMethod(current, 'clone'),
          };
        });
    const mode: FlowMode = fn.binding.type === 'unit' ? 'direct' : 'value';
    const base = env('self', f.lastUse, staged);
    const locals = base.locals as Map<string, Val>;
    fn.params.forEach((p, j) =>
      locals.set(p.id, { e: rPath(argument(j)), t: p.type, owned: true })
    );
    const { stmts, terminal } = lowerFlow(id, mode, observed, base, staged);
    return {
      index,
      params: fn.params.map((p, j) => ({
        kind: 'param',
        pat: rIdent(argument(j)),
        type: ty(p.type),
      })),
      args: fn.params.map((_, j) => rPath(argument(j))),
      type: fn.binding.type,
      mayFail: f.mayFail,
      body: finishBlock([...prev, ...stmts], terminal ? undefined : host.committed()),
    };
  };
  const actions = body.actions.map(
    (a, i): RustAction => ({
      name: actionIds[i]!,
      synchronous: a.convention === 'synchronous',
      ...entry(a.fn),
    })
  );
  for (const c of body.connections ?? []) entry(c.fn);
  for (const cap of body.capabilities) capabilityActionIds(cap).forEach(entry);
  for (const node of viewNodes(body.view))
    if (node.kind === 'element' && node.activate) entry(node.activate);
  for (const o of body.observers ?? []) entry(o.fn);
  for (const { replies } of info.behaviors.values()) replies.forEach(entry);
  const created = body.created.map(entry);
  const mounted = (body.mounted ?? []).map(entry);
  const updated = (body.updated ?? []).map(entry);
  const unmounted = (body.unmounted ?? []).map(entry);
  const entries = [...lowered.values()];
  return { entry, actions, created, mounted, updated, unmounted, entries };
}
