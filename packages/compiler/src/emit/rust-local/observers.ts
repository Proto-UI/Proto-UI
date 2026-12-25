/** Watched field tracking, after-frame deferral and observer preparation for Rust bodies. */
import type { affectedObservers } from '../../middle/body-facts.ts';
import { withRustOrigin, type Expr, type Stmt } from '../rust-ast.ts';
import { rField, rIdent, rPath } from '../rust-data.ts';
import type { BodyStorageContext } from './storage.ts';
import type { Receiver } from './types.ts';

export type BodyObserverContext = ReturnType<typeof createBodyObserverContext>;

export function createBodyObserverContext(
  base: BodyStorageContext,
  matchAffectedObservers: (published: readonly string[]) => ReturnType<typeof affectedObservers>
) {
  const { info, beh, x, value, types, host, name, behIdx, parts, facts, body } = base;
  const watched = [...new Set(info.observers.observers.flatMap((o) => o.watched))];
  const watchedIdx = new Map(watched.map((id, i) => [id, i]));
  const observerValue = (id: string, at: Receiver): Expr =>
    x.own(value(id, at), beh(id).binding.type);
  const orExprs = (exprs: readonly Expr[]): Expr =>
    exprs.reduce((a, b) => ({ kind: 'binary', op: '||', left: a, right: b }));
  // A hook that looks up parts waits for a frame, and so does one of a part that emits, because
  // its listener can look them up. Those authored after it wait too, in order.
  const fromFirstLookup = (fns: readonly string[]) => {
    const first = fns.findIndex(
      (fn) => info.partActions.has(fn) || (parts.joins.length > 0 && facts(fn).emits.size > 0)
    );
    return first < 0 ? [] : fns.slice(first);
  };
  const createdWaits = fromFirstLookup(body.created);
  const observerWaits = fromFirstLookup((body.observers ?? []).map((o) => o.fn));
  const afterFrame = [...new Set([...createdWaits, ...observerWaits])].map((fn) => ({
    fn,
    index: behIdx.get(fn)!,
    created: createdWaits.includes(fn),
  }));
  const prepareObservers = (published: readonly string[]) => {
    const matched = matchAffectedObservers(published);
    const affected = [...new Set(matched.flatMap((o) => o.watched))];
    const flag = (id: string) => rPath(`observer_changed_${watchedIdx.get(id)!}`);
    const checks: Stmt[] = affected.map((id) => {
      const pos = watchedIdx.get(id)!;
      const slot = rField(rPath('self'), `observer_value_${pos}`);
      const next = rPath('next');
      const watchedFn = beh(id);
      return withRustOrigin(
        {
          kind: 'let',
          pat: rIdent(`observer_changed_${pos}`),
          init: {
            kind: 'block',
            block: {
              stmts: [
                { kind: 'let', pat: rIdent('next'), init: observerValue(id, 'self') },
                {
                  kind: 'let',
                  pat: rIdent('changed'),
                  init: types.differs(watchedFn.binding.type, slot, next),
                },
                { kind: 'expr', expr: { kind: 'binary', op: '=', left: slot, right: next } },
              ],
              tail: rPath('changed'),
            },
          },
        },
        watchedFn.binding.source,
        watchedFn.binding.name
      );
    });
    const schedule: Stmt[] = matched.map((obs) =>
      withRustOrigin(
        {
          kind: 'expr',
          expr: {
            kind: 'if',
            cond: orExprs([...new Set(obs.watched)].map(flag)),
            then: {
              stmts: [
                withRustOrigin(
                  observerWaits.includes(obs.fn)
                    ? host.afterFrame(behIdx.get(obs.fn)!)
                    : host.reserve(name, behIdx.get(obs.fn)!),
                  obs.source,
                  beh(obs.fn).binding.name
                ),
              ],
            },
          },
        },
        obs.source,
        beh(obs.fn).binding.name
      )
    );
    const flags = affected.map(flag);
    return { checks, schedule, flags };
  };
  return {
    watched,
    watchedIdx,
    observerValue,
    orExprs,
    createdWaits,
    observerWaits,
    afterFrame,
    prepareObservers,
  };
}
