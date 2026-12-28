import type { Prototype } from '@proto.ui/core';
import rootProto from './root.proto';
import scrollbarProto from './scrollbar.proto';
import thumbProto from './thumb.proto';
import viewportProto from './viewport.proto';
import type {
  BrutalistScrollAreaRootExposes,
  BrutalistScrollAreaRootProps,
  BrutalistScrollAreaScrollbarExposes,
  BrutalistScrollAreaScrollbarProps,
  BrutalistScrollAreaThumbExposes,
  BrutalistScrollAreaThumbProps,
  BrutalistScrollAreaViewportExposes,
  BrutalistScrollAreaViewportProps,
} from './types';

export const BrutalistScrollAreaRoot: Prototype<
  BrutalistScrollAreaRootProps,
  BrutalistScrollAreaRootExposes
> = rootProto as Prototype<BrutalistScrollAreaRootProps, BrutalistScrollAreaRootExposes>;

export const BrutalistScrollAreaScrollbar: Prototype<
  BrutalistScrollAreaScrollbarProps,
  BrutalistScrollAreaScrollbarExposes
> = scrollbarProto as Prototype<
  BrutalistScrollAreaScrollbarProps,
  BrutalistScrollAreaScrollbarExposes
>;

export const BrutalistScrollAreaThumb: Prototype<
  BrutalistScrollAreaThumbProps,
  BrutalistScrollAreaThumbExposes
> = thumbProto as Prototype<BrutalistScrollAreaThumbProps, BrutalistScrollAreaThumbExposes>;

export const BrutalistScrollAreaViewport: Prototype<
  BrutalistScrollAreaViewportProps,
  BrutalistScrollAreaViewportExposes
> = viewportProto as Prototype<
  BrutalistScrollAreaViewportProps,
  BrutalistScrollAreaViewportExposes
>;

export { BrutalistScrollAreaRoot as brutalistScrollAreaRoot };
export { BrutalistScrollAreaViewport as brutalistScrollAreaViewport };
export { BrutalistScrollAreaScrollbar as brutalistScrollAreaScrollbar };
export { BrutalistScrollAreaThumb as brutalistScrollAreaThumb };
export type {
  BrutalistScrollAreaRootProps,
  BrutalistScrollAreaRootExposes,
  BrutalistScrollAreaViewportProps,
  BrutalistScrollAreaViewportExposes,
  BrutalistScrollAreaScrollbarProps,
  BrutalistScrollAreaScrollbarExposes,
  BrutalistScrollAreaThumbProps,
  BrutalistScrollAreaThumbExposes,
} from './types';
