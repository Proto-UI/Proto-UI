import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionHeading } from '@proto.ui/prototypes-base/accordion';

export default definePrototype({
  name: 'duostrap-accordion-heading',
  setup(def) {
    asAccordionHeading();
    def.rule({ when: () => true, style: tw('block m-0 min-w-0 border-b-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
