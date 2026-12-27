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
  name: 'duostrap-accordion-item',
  setup(def) {
    asAccordionItem();
    def.rule({
      when: () => true,
      style: tw('block min-w-0 mb-[2px] rounded-[4px] border border-[#e5e5e5] bg-background'),
    });
    const scheme = def.meta.preference('preference.colorScheme');
    def.rule({ when: (read) => read.get(scheme) === 'dark', style: tw('border-border') });
    return (r) => r.slot();
  },
});
