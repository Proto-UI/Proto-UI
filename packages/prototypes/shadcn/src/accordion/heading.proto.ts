import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAccordionHeading } from '@proto.ui/prototypes-base/accordion';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-accordion-heading',
  setup(def) {
    asAccordionHeading();
    setupShadcnStyleSelection04(def, 'nova');
    def.rule({ when: () => true, style: tw('flex m-0 min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
