import type { Prototype } from '@proto.ui/core';
import type {
  ScrollAreaRootExposes,
  ScrollAreaRootProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarProps,
  ScrollAreaThumbExposes,
  ScrollAreaThumbProps as BaseScrollAreaThumbProps,
} from '@proto.ui/prototypes-base/scroll-area';
import rootProto from './root.proto';
import scrollbarProto from './scrollbar.proto';
import thumbProto from './thumb.proto';

export type ScrollAreaThumbProps = BaseScrollAreaThumbProps & {
  material?: 'auto' | 'opaque';
};

export const scrollAreaRoot: Prototype<ScrollAreaRootProps, ScrollAreaRootExposes> =
  rootProto as Prototype<ScrollAreaRootProps, ScrollAreaRootExposes>;
export const scrollAreaScrollbar: Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes> =
  scrollbarProto as Prototype<ScrollAreaScrollbarProps, ScrollAreaScrollbarExposes>;
export const scrollAreaThumb: Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes> =
  thumbProto as Prototype<ScrollAreaThumbProps, ScrollAreaThumbExposes>;

export { scrollAreaRoot as liquidGlassScrollAreaRoot };
export {
  default as scrollAreaViewport,
  default as liquidGlassScrollAreaViewport,
} from './viewport.proto';
export { scrollAreaScrollbar as liquidGlassScrollAreaScrollbar };
export { scrollAreaThumb as liquidGlassScrollAreaThumb };
export type {
  ScrollAreaRootProps,
  ScrollAreaRootExposes,
  ScrollAreaRootStateHandles,
  ScrollAreaRootAsHookContract,
  ScrollAreaViewportProps,
  ScrollAreaViewportExposes,
  ScrollAreaViewportStateHandles,
  ScrollAreaViewportAsHookContract,
  ScrollAreaScrollbarProps,
  ScrollAreaScrollbarExposes,
  ScrollAreaScrollbarStateHandles,
  ScrollAreaScrollbarAsHookContract,
  ScrollAreaThumbExposes,
  ScrollAreaThumbStateHandles,
  ScrollAreaThumbAsHookContract,
} from '@proto.ui/prototypes-base/scroll-area';
