import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { ACCORDION_ITEM_FAMILY } from './shared';
import type { AccordionHeadingHookResult } from './types';

export const asAccordionHeading: AsHook<AccordionHeadingHookResult> =
  defineAsHook<AccordionHeadingHookResult>({
    name: 'as-accordion-heading',
    setup(def) {
      def.anatomy.claim(ACCORDION_ITEM_FAMILY, { role: 'heading' });
      const props = def.props.define({
        level: {
          type: 'number',
          default: 3,
          empty: 'fallback',
          constraints: { integer: true, min: 1, max: 6 },
        },
      });
      const accessible = asAccessible();
      accessible.role('heading');
      accessible.state('level', props.level);
      def.expose.state('level', props.level);
      return { level: props.level };
    },
  });

const accordionHeading = definePrototype({
  name: 'base-accordion-heading',
  setup() {
    asAccordionHeading();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default accordionHeading;
