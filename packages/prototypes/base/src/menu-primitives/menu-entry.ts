import type { ActionContext, Definition, OrderedParts, ReadHandle } from '@proto.ui/core/authoring';
import type { ActionMenuFamily, MENU_ROW } from './parts';

export type MenuEntry = {
  /** Gives the focus to the last row, or to the row of a value, or else to the first one. */
  ask(run: ActionContext, last: boolean, value: string, reason: string): void;
  cancel(run: ActionContext): void;
};

/** Moves the focus into a panel. The panel and its rows can come after the request; it waits for them. */
export function menuEntry(
  def: Definition,
  family: ActionMenuFamily,
  panel: { open: ReadHandle<boolean>; level: ReadHandle<string>; skipDisabled: boolean }
): MenuEntry {
  const { open, level, skipDisabled } = panel;
  const waiting = def.state.define<boolean>('__authoring_entryWaiting', {
    initialize: () => false,
  });
  const atLast = def.state.define<boolean>('__authoring_entryAtLast', { initialize: () => false });
  const atValue = def.state.define<string>('__authoring_entryAtValue', { initialize: () => '' });
  const source = def.state.define<string>('__authoring_entrySource', { initialize: () => '' });
  const turn = def.state.define<number>('__authoring_entryTurn', { initialize: () => 0 });
  const enter = (run: ActionContext, items: OrderedParts<typeof MENU_ROW>): void => {
    const all = items.where('rowLevel', run.get(level));
    const rows = skipDisabled ? all.where('disabled', false) : all;
    if (rows.length === 0) return;
    run.set(waiting, false);
    const value = run.get(atValue);
    const named = value === '' ? -1 : rows.indexOfState('rowValue', value);
    const row = rows.at(named >= 0 ? named : run.get(atLast) ? rows.length - 1 : 0);
    const reason = run.get(source);
    if (reason === 'keyboard') row.focusSelf({ reason: 'keyboard', preventScroll: true });
    else if (reason === 'pointer') row.focusSelf({ reason: 'pointer', preventScroll: true });
    else row.focusSelf({ reason: 'programmatic', preventScroll: true });
  };
  def.observe(
    [open, turn],
    def.action('enterPanel', (run) => {
      if (run.get(waiting) && run.get(open)) enter(run, run.anatomy.order.partsOf(family, 'item'));
    })
  );
  def.anatomy.subscribeParts(family, 'item', (run, items) => {
    if (run.get(waiting) && run.get(open)) enter(run, items);
  });
  return {
    ask(run, last, value, reason) {
      run.set(waiting, true);
      run.set(atLast, last);
      run.set(atValue, value);
      run.set(source, reason);
      run.set(turn, run.get(turn) + 1);
    },
    cancel(run) {
      run.set(waiting, false);
    },
  };
}
