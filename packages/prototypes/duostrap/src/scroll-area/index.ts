import type { Prototype } from '@proto.ui/core';
import type {
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps,
  ScrollAreaViewportExposes,
  ScrollAreaViewportProps,
} from '@proto.ui/prototypes-base/scroll-area';
import rootProto from './root.proto';
import scrollbarProto from './scrollbar.proto';
import thumbProto from './thumb.proto';
import viewportProto from './viewport.proto';

export const scrollAreaRoot: Prototype<ScrollAreaRootProps, ScrollAreaRootExposes> =
  rootProto as Prototype<ScrollAreaRootProps, ScrollAreaRootExposes>;
export const scrollAreaScrollbar: Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes> =
  scrollbarProto as Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes>;
export const scrollAreaThumb: Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes> =
  thumbProto as Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes>;
export const scrollAreaViewport: Prototype<ScrollAreaViewportProps, ScrollAreaViewportExposes> =
  viewportProto as Prototype<ScrollAreaViewportProps, ScrollAreaViewportExposes>;

export { scrollAreaRoot as duostrapScrollAreaRoot };
export { scrollAreaViewport as duostrapScrollAreaViewport };
export { scrollAreaScrollbar as duostrapScrollAreaScrollbar };
export { scrollAreaThumb as duostrapScrollAreaThumb };
export type {
  ScrollAreaRootProps,
  ScrollAreaRootExposes,
  ScrollAreaViewportProps,
  ScrollAreaViewportExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaThumbProps,
  ScrollAreaThumbExposes,
} from '@proto.ui/prototypes-base/scroll-area';
