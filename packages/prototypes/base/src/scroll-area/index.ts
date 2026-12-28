import type { AsHookCaller, Prototype } from '@proto.ui/core';
import scrollAreaRootProto, {
  asScrollAreaRoot as asScrollAreaRootProto,
  type ScrollAreaRootHookResult,
} from './root.proto';
import scrollAreaScrollbarProto, {
  asScrollAreaScrollbar as asScrollAreaScrollbarProto,
  type ScrollAreaOrientation,
  type ScrollAreaScrollbarHookResult,
} from './scrollbar.proto';
import scrollAreaThumbProto, {
  asScrollAreaThumb as asScrollAreaThumbProto,
  type ScrollAreaThumbHookResult,
} from './thumb.proto';
import viewportProto, { asScrollAreaViewport as viewportHook } from './viewport.proto';
import type {
  ScrollAreaViewportProps,
  ScrollAreaViewportExposes,
  ScrollAreaViewportAsHookContract,
  ScrollAreaRootAsHookContract,
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaScrollbarAsHookContract,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaThumbAsHookContract,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps,
} from './types';

const scrollAreaRoot: Prototype<ScrollAreaRootProps, ScrollAreaRootExposes> =
  scrollAreaRootProto as Prototype<ScrollAreaRootProps, ScrollAreaRootExposes>;

const scrollAreaScrollbar: Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes> =
  scrollAreaScrollbarProto as Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes>;

const scrollAreaThumb: Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes> =
  scrollAreaThumbProto as Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes>;

const asScrollAreaRoot = asScrollAreaRootProto as unknown as AsHookCaller<
  ScrollAreaRootProps,
  ScrollAreaRootExposes,
  ScrollAreaRootAsHookContract
>;

const asScrollAreaScrollbar = asScrollAreaScrollbarProto as unknown as AsHookCaller<
  ScrollAreaScrollbarProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarAsHookContract
>;

const asScrollAreaThumb = asScrollAreaThumbProto as unknown as AsHookCaller<
  ScrollAreaThumbProps,
  ScrollAreaThumbExposes,
  ScrollAreaThumbAsHookContract
>;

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

export type {
  ScrollAreaOrientation,
  ScrollAreaRootHookResult,
  ScrollAreaScrollbarHookResult,
  ScrollAreaThumbHookResult,
};

export { SCROLL_AREA_FAMILY } from './shared';
export { asScrollAreaRoot, scrollAreaRoot };
export const scrollAreaViewport = viewportProto as Prototype<
  ScrollAreaViewportProps,
  ScrollAreaViewportExposes
>;
export const asScrollAreaViewport = viewportHook as unknown as AsHookCaller<
  ScrollAreaViewportProps,
  ScrollAreaViewportExposes,
  ScrollAreaViewportAsHookContract
>;
export { asScrollAreaScrollbar, scrollAreaScrollbar };
export { asScrollAreaThumb, scrollAreaThumb };

export default scrollAreaRoot;
