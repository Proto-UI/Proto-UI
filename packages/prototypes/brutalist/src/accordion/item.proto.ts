import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionItem } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  name: 'brutalist-accordion-item',
  setup(def) {
    asAccordionItem();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 rounded-base overflow-hidden border-2 border-border bg-background shadow-[4px_4px_0_0_var(--pui-foreground)]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
