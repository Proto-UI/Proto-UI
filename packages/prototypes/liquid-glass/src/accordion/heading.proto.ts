import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionHeading } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  name: 'liquid-glass-accordion-heading',
  setup(def) {
    asAccordionHeading();
    def.rule({ when: () => true, style: tw('block m-0 min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
