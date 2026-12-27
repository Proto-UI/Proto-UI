import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionRoot } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-accordion-root',
  setup(def) {
    const { orientation, direction } = asAccordionRoot();
    def.rule({ when: () => true, style: tw('flex w-full min-w-0 gap-3 text-foreground') });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex-row flex-wrap'),
    });
    def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('flex-col') });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    return (r) => r.slot();
  },
});
