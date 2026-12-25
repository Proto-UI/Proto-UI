import { definePrototype, tw } from '@proto.ui/core/authoring';
import { GROUP } from '../content-surface';
import { FIELDSET_ROWS } from './rows-context';

/** The card of a form. It cuts off the line that the first row draws above itself. */
export default definePrototype({
  name: 'liquid-glass-fieldset-rows',
  setup(def) {
    const contrast = def.meta.preference('preference.contrast');
    def.context.provide(FIELDSET_ROWS, () => ({ rows: true as const }));
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col overflow-hidden', GROUP),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('border-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
