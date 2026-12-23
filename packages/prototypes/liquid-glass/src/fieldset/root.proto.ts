import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldsetRoot, FIELDSET_CONTEXT } from '@proto.ui/prototypes-base/fieldset';
export default definePrototype({
  name: 'liquid-glass-fieldset-root',
  setup(def) {
    const inherited = asFieldsetRoot();
    const ancestorFieldset = def.context.consumeOptional(FIELDSET_CONTEXT);
    const nested = def.derive<boolean>(
      'nested',
      (read) => read.get(ancestorFieldset).kind === 'some'
    );
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 flex-col gap-3 border border-border text-foreground'),
    });
    def.rule({ when: (read) => !read.get(nested), style: tw('rounded-2xl bg-secondary p-4') });
    def.rule({ when: (read) => read.get(nested), style: tw('rounded-xl bg-background p-3') });
    def.rule({ when: (read) => read.get(inherited.disabled), style: tw('cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
