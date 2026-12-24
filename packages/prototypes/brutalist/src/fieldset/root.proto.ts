import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot } from '@proto.ui/prototypes-base/fieldset';

export default definePrototype({
  name: 'brutalist-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-4 font-sans font-medium text-foreground'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
