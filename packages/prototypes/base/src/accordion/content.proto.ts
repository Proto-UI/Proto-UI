import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { projectDisclosureContent, setupDisclosureContent } from '../behaviors/disclosure-content';
import { ACCORDION_ITEM_CONTEXT, ACCORDION_ITEM_FAMILY } from './shared';
import type { AccordionContentHandles } from './types';

export const asAccordionContent: AsHook<AccordionContentHandles> =
  defineAsHook<AccordionContentHandles>({
    name: 'as-accordion-content',
    setup(def) {
      def.anatomy.claim(ACCORDION_ITEM_FAMILY, { role: 'content' });
      const props = def.props.define({
        region: { type: 'boolean', default: false, empty: 'fallback' },
      });
      const accessible = asAccessible();
      accessible.part(ACCORDION_ITEM_FAMILY, { key: 'panel' });
      accessible.role(def.derive('role', (read) => (read.get(props.region) ? 'region' : '')));
      accessible.relation('labelledBy', {
        target: { kind: 'part', family: ACCORDION_ITEM_FAMILY, role: 'trigger', key: 'panel' },
      });
      const owner = def.context.consumeOptional(ACCORDION_ITEM_CONTEXT);
      const owned = def.derive('ownerOpen', (read) => {
        const next = read.get(owner);
        return next.kind === 'some' && next.value.open;
      });
      return setupDisclosureContent(def, owned, ACCORDION_ITEM_CONTEXT);
    },
    projectHandle: projectDisclosureContent,
  });

const accordionContent = definePrototype({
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
  name: 'base-accordion-content',
  setup() {
    asAccordionContent();
    return (r) => r.slot();
  },
});

export default accordionContent;
