import type { AsHookCaller, Prototype } from '@proto.ui/core';
import toastTitleProto, { asToastTitle as asToastTitleProto } from './title.proto';
import toastDescriptionProto, {
  asToastDescription as asToastDescriptionProto,
} from './description.proto';
import type {
  ToastDescriptionAsHookContract,
  ToastDescriptionExposes,
  ToastDescriptionProps,
  ToastTitleAsHookContract,
  ToastTitleExposes,
  ToastTitleProps,
} from './types';

export { default as toastRoot, asToastRoot } from './root.proto';
export { default as toastViewport, asToastViewport } from './viewport.proto';
export const asToastTitle: AsHookCaller<
  ToastTitleProps,
  ToastTitleExposes,
  ToastTitleAsHookContract
> = asToastTitleProto as unknown as AsHookCaller<
  ToastTitleProps,
  ToastTitleExposes,
  ToastTitleAsHookContract
>;
export const toastTitle: Prototype<ToastTitleProps, ToastTitleExposes> =
  toastTitleProto as Prototype<ToastTitleProps, ToastTitleExposes>;
export const asToastDescription: AsHookCaller<
  ToastDescriptionProps,
  ToastDescriptionExposes,
  ToastDescriptionAsHookContract
> = asToastDescriptionProto as unknown as AsHookCaller<
  ToastDescriptionProps,
  ToastDescriptionExposes,
  ToastDescriptionAsHookContract
>;
export const toastDescription: Prototype<ToastDescriptionProps, ToastDescriptionExposes> =
  toastDescriptionProto as Prototype<ToastDescriptionProps, ToastDescriptionExposes>;
export { default as toastAction, asToastAction } from './action.proto';
export { default as toastClose, asToastClose } from './close.proto';
export { default } from './root.proto';
export {
  TOAST_FAMILY,
  TOAST_CONTEXT,
  TOAST_VIEWPORT_CONTEXT,
  TOAST_POSITIONS,
  TOAST_TYPES,
  TOAST_SWIPE_DIRECTIONS,
} from './shared';
export type { ToastViewportContextValue } from './shared';
export type * from './types';
