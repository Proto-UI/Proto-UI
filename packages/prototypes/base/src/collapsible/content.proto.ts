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
      return setupDisclosureContent(def, COLLAPSIBLE_CONTEXT);
    },
    projectHandle: projectDisclosureContent,
  });

const collapsibleContent = definePrototype({
  name: 'base-collapsible-content',
  setup() {
    asCollapsibleContent();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default collapsibleContent;
