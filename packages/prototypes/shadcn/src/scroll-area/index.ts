import type { Prototype } from '@proto.ui/core';
import rootProto from './root.proto';
import viewportProto from './viewport.proto';
import scrollbarProto from './scrollbar.proto';
import thumbProto from './thumb.proto';
import type {
  ShadcnScrollAreaRootExposes,
  ShadcnScrollAreaRootProps,
  ShadcnScrollAreaViewportExposes,
  ShadcnScrollAreaViewportProps,
  ShadcnScrollAreaScrollbarExposes,
  ShadcnScrollAreaScrollbarProps,
  ShadcnScrollAreaThumbExposes,
  ShadcnScrollAreaThumbProps,
} from './types';

export const ShadcnScrollAreaRoot: Prototype<
  ShadcnScrollAreaRootProps,
  ShadcnScrollAreaRootExposes
> = rootProto as Prototype<ShadcnScrollAreaRootProps, ShadcnScrollAreaRootExposes>;

export const ShadcnScrollAreaScrollbar: Prototype<
  ShadcnScrollAreaScrollbarProps,
  ShadcnScrollAreaScrollbarExposes
> = scrollbarProto as Prototype<ShadcnScrollAreaScrollbarProps, ShadcnScrollAreaScrollbarExposes>;

export const ShadcnScrollAreaThumb: Prototype<
  ShadcnScrollAreaThumbProps,
  ShadcnScrollAreaThumbExposes
> = thumbProto as Prototype<ShadcnScrollAreaThumbProps, ShadcnScrollAreaThumbExposes>;

export { ShadcnScrollAreaRoot as shadcnScrollAreaRoot };
export const ShadcnScrollAreaViewport = viewportProto as Prototype<
  ShadcnScrollAreaViewportProps,
  ShadcnScrollAreaViewportExposes
>;
export { ShadcnScrollAreaViewport as shadcnScrollAreaViewport };
export { ShadcnScrollAreaScrollbar as shadcnScrollAreaScrollbar };
export { ShadcnScrollAreaThumb as shadcnScrollAreaThumb };
export type {
  ShadcnScrollAreaRootProps,
  ShadcnScrollAreaRootExposes,
  ShadcnScrollAreaRootStateHandles,
  ShadcnScrollAreaRootAsHookContract,
  ShadcnScrollAreaViewportProps,
  ShadcnScrollAreaViewportExposes,
  ShadcnScrollAreaViewportStateHandles,
  ShadcnScrollAreaViewportAsHookContract,
  ShadcnScrollAreaScrollbarProps,
  ShadcnScrollAreaScrollbarExposes,
  ShadcnScrollAreaScrollbarStateHandles,
  ShadcnScrollAreaScrollbarAsHookContract,
  ShadcnScrollAreaThumbProps,
  ShadcnScrollAreaThumbExposes,
  ShadcnScrollAreaThumbStateHandles,
  ShadcnScrollAreaThumbAsHookContract,
} from './types';
