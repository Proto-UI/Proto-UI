import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  asScrollAreaViewport,
  type ScrollAreaViewportHookResult,
} from '../scroll-area/viewport.proto';
import { VIRTUAL_LIST_FAMILY } from './authoring';

/** The viewport keeps the original scroll owner and focus facts. */
export const asVirtualListViewport: AsHook<ScrollAreaViewportHookResult> = defineAsHook({
  name: 'as-virtual-list-viewport-authoring',
  setup(def) {
    const viewport = asScrollAreaViewport();
    def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'viewport' });
    return viewport;
  },
});

export default definePrototype({
  name: 'base-virtual-list-viewport',
  setup() {
    asVirtualListViewport();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
