import type { Prototype } from '@proto.ui/core';
import rootProto from './root.proto';
import thumbProto from './thumb.proto';
import type {
  ShadcnScrollAreaRootExposes,
  ShadcnScrollAreaRootProps,
  ShadcnScrollAreaThumbExposes,
  ShadcnScrollAreaThumbProps,
} from './types';

export const ShadcnScrollAreaRoot: Prototype<
  ShadcnScrollAreaRootProps,
  ShadcnScrollAreaRootExposes
> = rootProto as Prototype<ShadcnScrollAreaRootProps, ShadcnScrollAreaRootExposes>;

export const ShadcnScrollAreaThumb: Prototype<
  ShadcnScrollAreaThumbProps,
  ShadcnScrollAreaThumbExposes
> = thumbProto as Prototype<ShadcnScrollAreaThumbProps, ShadcnScrollAreaThumbExposes>;

export { ShadcnScrollAreaRoot as shadcnScrollAreaRoot };
export {
  default as ShadcnScrollAreaViewport,
  default as shadcnScrollAreaViewport,
} from './viewport.proto';
export {
  default as ShadcnScrollAreaScrollbar,
  default as shadcnScrollAreaScrollbar,
} from './scrollbar.proto';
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
