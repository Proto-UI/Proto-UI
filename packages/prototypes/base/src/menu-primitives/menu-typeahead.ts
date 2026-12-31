import { text, type Definition, type KeyFacts, type ReadHandle } from '@proto.ui/core/authoring';
import type { ActionMenuFamily } from './parts';

/** Letters typed one after the other within this time are one word. */
const WORD_MILLISECONDS = 400;

/** A typed letter moves the focus to the next row of this level that begins with it. */
export function menuTypeahead(
  def: Definition,
  family: ActionMenuFamily,
  menu: { open: ReadHandle<boolean>; level: ReadHandle<string>; skipDisabled: boolean }
): void {
  const { open, level, skipDisabled } = menu;
  const word = def.state.define<string>('__authoring_typeaheadWord', { initialize: () => '' });
  const typedAt = def.state.define<number>('__authoring_typeaheadTime', { initialize: () => 0 });
  def.lifecycle.onUnmounted(def.action('forgetWord', (run) => run.set(word, '')));
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('typeahead', (run, event) => {
      if (
        !run.get(open) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        text.utf16Length(event.key) !== 1
      )
        return;
      const all = run.anatomy.order.partsOf(family, 'item').where('rowLevel', run.get(level));
      if (all.indexOfState('focused', true) < 0) return;
      const now = run.now();
      const before = now - run.get(typedAt) < WORD_MILLISECONDS ? run.get(word) : '';
      if (before === '' && event.key === ' ') return;
      const rows = skipDisabled ? all.where('disabled', false) : all;
      const current = rows.indexOfState('focused', true);
      const letter = text.fold(event.key);
      const typed = before + letter;
      const continued = rows.matchPrefix(
        'rowLabel',
        typed,
        before === '' || current < 0 ? current + 1 : current
      );
      const alone = continued < 0 && before !== '';
      const match = alone ? rows.matchPrefix('rowLabel', letter, current + 1) : continued;
      run.set(word, alone && match >= 0 ? letter : typed);
      run.set(typedAt, now);
      if (match >= 0) rows.at(match).focusSelf({ reason: 'keyboard' });
    })
  );
}
