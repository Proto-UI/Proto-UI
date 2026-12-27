import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SCROLL_AREA_CONTEXT, SCROLL_AREA_FAMILY } from './shared';

export interface ScrollAreaRootHookResult {}

/*
 * P-BASE-SCROLL-AREA-ROOT-NO-BEHAVIOR: absence of event, state, and focus syntax is the implementation.
 */
export const asScrollAreaRoot: AsHook<ScrollAreaRootHookResult> =
  defineAsHook<ScrollAreaRootHookResult>({
    name: 'as-scroll-area-root',
    setup(def) {
      def.context.provide(SCROLL_AREA_CONTEXT, () => ({ family: 'base-scroll-area' as const }));
      def.anatomy.claim(SCROLL_AREA_FAMILY, { role: 'root' });
      return {};
    },
  });

export const scrollAreaRoot = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-scroll-area-root',
  setup() {
    asScrollAreaRoot();
    return (r) => r.slot();
  },
});

export default scrollAreaRoot;
