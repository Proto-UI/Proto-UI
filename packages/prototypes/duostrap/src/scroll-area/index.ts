import type { Prototype } from '@proto.ui/core';
import type {
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps,
} from '@proto.ui/prototypes-base/scroll-area';
import rootProto from './root.proto';
import scrollbarProto from './scrollbar.proto';
import thumbProto from './thumb.proto';

export const scrollAreaRoot: Prototype<ScrollAreaRootProps, ScrollAreaRootExposes> =
  rootProto as Prototype<ScrollAreaRootProps, ScrollAreaRootExposes>;
export const scrollAreaScrollbar: Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes> =
  scrollbarProto as Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes>;
export const scrollAreaThumb: Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes> =
  thumbProto as Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes>;

export { scrollAreaRoot as duostrapScrollAreaRoot };
export {
  default as scrollAreaViewport,
  default as duostrapScrollAreaViewport,
} from './viewport.proto';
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
