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
  name: 'duostrap-accordion-root',
  setup(def) {
    const { orientation, direction } = asAccordionRoot();
    def.rule({
      when: () => true,
      style: tw('block min-w-0 mb-[20px] text-foreground text-[14px] leading-[20px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex flex-row flex-wrap gap-2'),
    });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    return (r) => r.slot();
  },
});
