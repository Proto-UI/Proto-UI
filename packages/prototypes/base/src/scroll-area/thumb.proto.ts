import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SCROLL_AREA_FAMILY } from './shared';

export interface ScrollAreaThumbHookResult {}

/*
 * P-BASE-SCROLL-AREA-THUMB-NO-BEHAVIOR: absence of event, state, and focus syntax is the implementation.
 */
export const asScrollAreaThumb: AsHook<ScrollAreaThumbHookResult> =
  defineAsHook<ScrollAreaThumbHookResult>({
    name: 'as-scroll-area-thumb',
    setup(def) {
      def.anatomy.claim(SCROLL_AREA_FAMILY, { role: 'thumb' });
      return {};
    },
  });

export const scrollAreaThumb = definePrototype({
  name: 'base-scroll-area-thumb',
  setup() {
    asScrollAreaThumb();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default scrollAreaThumb;
