import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot } from '@proto.ui/prototypes-base/fieldset';
export default definePrototype({
  name: 'duostrap-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    def.rule({
      when: () => true,
      style: tw('block w-full min-w-0 m-0 p-0 border-0 text-foreground'),
    });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
