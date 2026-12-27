import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionHeading } from '@proto.ui/prototypes-base/accordion';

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
  name: 'duostrap-accordion-heading',
  setup(def) {
    asAccordionHeading();
    def.rule({ when: () => true, style: tw('block m-0 min-w-0 border-b-0') });
    return (r) => r.slot();
  },
});
