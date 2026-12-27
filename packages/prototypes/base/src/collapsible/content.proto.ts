import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { projectDisclosureContent, setupDisclosureContent } from '../behaviors/disclosure-content';
import {
  COLLAPSIBLE_CONTEXT,
  COLLAPSIBLE_FAMILY,
  rejectDuplicateCollapsibleContent,
} from './shared';
import type { CollapsibleContentHandles } from './types';

export const asCollapsibleContent: AsHook<CollapsibleContentHandles> =
  defineAsHook<CollapsibleContentHandles>({
    name: 'as-collapsible-content',
    setup(def) {
      def.anatomy.claim(COLLAPSIBLE_FAMILY, { role: 'content' });
      def.lifecycle.onCreated(
        def.action('rejectDuplicateContent', (run) => rejectDuplicateCollapsibleContent(run))
      );
      asAccessible().part(COLLAPSIBLE_FAMILY, { key: 'content' });
      const owner = def.context.consumeOptional(COLLAPSIBLE_CONTEXT);
      const owned = def.derive('ownerOpen', (read) => {
        const next = read.get(owner);
        return next.kind === 'some' && next.value.open;
      });
      return setupDisclosureContent(def, owned, COLLAPSIBLE_CONTEXT);
    },
    projectHandle: projectDisclosureContent,
  });

const collapsibleContent = definePrototype({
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
  name: 'base-collapsible-content',
  setup() {
    asCollapsibleContent();
    return (r) => r.slot();
  },
});

export default collapsibleContent;
