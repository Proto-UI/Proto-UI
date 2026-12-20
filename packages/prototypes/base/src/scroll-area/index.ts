import type { Prototype } from '@proto.ui/core';
import scrollAreaRootProto, { asScrollAreaRoot, type ScrollAreaRootHookResult } from './root.proto';
import scrollAreaScrollbarProto, {
  asScrollAreaScrollbar,
  type ScrollAreaScrollbarHookResult,
} from './scrollbar.proto';
import scrollAreaThumbProto, {
  asScrollAreaThumb,
  type ScrollAreaThumbHookResult,
} from './thumb.proto';
import type {
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps,
} from './types';

const scrollAreaRoot: Prototype<ScrollAreaRootProps, ScrollAreaRootExposes> =
  scrollAreaRootProto as Prototype<ScrollAreaRootProps, ScrollAreaRootExposes>;
const scrollAreaScrollbar: Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes> =
  scrollAreaScrollbarProto as Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes>;
const scrollAreaThumb: Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes> =
  scrollAreaThumbProto as Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes>;

export type {
  ScrollAreaRootAsHookContract,
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaRootStateHandles,
  ScrollAreaScrollbarAsHookContract,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaScrollbarStateHandles,
  ScrollAreaThumbAsHookContract,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps,
  ScrollAreaThumbStateHandles,
  ScrollAreaViewportAsHookContract,
  ScrollAreaViewportExposes,
  ScrollAreaViewportProps,
  ScrollAreaViewportStateHandles,
} from './types';
export type { ScrollAreaRootHookResult, ScrollAreaScrollbarHookResult, ScrollAreaThumbHookResult };

export { SCROLL_AREA_FAMILY } from './shared';
export { asScrollAreaRoot, scrollAreaRoot };
export { asScrollAreaViewport, default as scrollAreaViewport } from './viewport.proto';
export { asScrollAreaScrollbar, scrollAreaScrollbar };
export { asScrollAreaThumb, scrollAreaThumb };

export default scrollAreaRoot;
