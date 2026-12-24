import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot, FIELDSET_CONTEXT } from '@proto.ui/prototypes-base/fieldset';
import { GROUP } from '../content-surface';
export default definePrototype({
  name: 'liquid-glass-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    const ancestorFieldset = def.context.consumeOptional(FIELDSET_CONTEXT);
    const nested = def.derive<boolean>(
      'nested',
      (read) => read.get(ancestorFieldset).kind === 'some'
    );
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 flex-col gap-3') });
    def.rule({ when: (read) => !read.get(nested), style: tw(GROUP, 'p-4') });
    // A group inside a group is a section of the same card, not a second card.
    def.rule({
      when: (read) => read.get(nested),
      style: tw('border-t border-border pt-3 text-secondary-foreground'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
