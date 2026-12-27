import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionItem } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'brutalist-accordion-item',
  setup(def) {
    asAccordionItem();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 rounded-base overflow-hidden border-2 border-border bg-background shadow-[4px_4px_0_0_var(--pui-foreground)]'
      ),
    });
    return (r) => r.slot();
  },
});
