import type { AsHookCaller, Prototype } from '@proto.ui/core';
import type { ContextKey } from '@proto.ui/types';
import {
  TOAST_VIEWPORT_CONTEXT as toastViewportContext,
  type ToastViewportContextValue,
} from './shared';
import toastRootProto, { asToastRoot as asToastRootProto } from './root.proto';
import toastViewportProto, { asToastViewport as asToastViewportProto } from './viewport.proto';
import toastTitleProto, { asToastTitle as asToastTitleProto } from './title.proto';
import toastDescriptionProto, {
  asToastDescription as asToastDescriptionProto,
} from './description.proto';
import toastActionProto, { asToastAction as asToastActionProto } from './action.proto';
import toastCloseProto, { asToastClose as asToastCloseProto } from './close.proto';
import type {
  ToastActionAsHookContract,
  ToastCloseAsHookContract,
  ToastActionExposes,
  ToastCloseExposes,
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionAsHookContract,
  ToastDescriptionExposes,
  ToastDescriptionProps,
  ToastRootAsHookContract,
  ToastRootExposes,
  ToastRootProps,
  ToastTitleAsHookContract,
  ToastTitleExposes,
  ToastTitleProps,
  ToastViewportAsHookContract,
  ToastViewportExposes,
  ToastViewportProps,
} from './types';

export const asToastRoot: AsHookCaller<ToastRootProps, ToastRootExposes, ToastRootAsHookContract> =
  asToastRootProto as unknown as AsHookCaller<
    ToastRootProps,
    ToastRootExposes,
    ToastRootAsHookContract
  >;
export const toastRoot: Prototype<ToastRootProps, ToastRootExposes> =
  toastRootProto as unknown as Prototype<ToastRootProps, ToastRootExposes>;
export const asToastViewport: AsHookCaller<
  ToastViewportProps,
  ToastViewportExposes,
  ToastViewportAsHookContract
> = asToastViewportProto as unknown as AsHookCaller<
  ToastViewportProps,
  ToastViewportExposes,
  ToastViewportAsHookContract
>;
export const toastViewport: Prototype<ToastViewportProps, ToastViewportExposes> =
  toastViewportProto as unknown as Prototype<ToastViewportProps, ToastViewportExposes>;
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
export const asToastAction: AsHookCaller<
  ToastActionProps,
  ToastActionExposes,
  ToastActionAsHookContract
> = asToastActionProto as unknown as AsHookCaller<
  ToastActionProps,
  ToastActionExposes,
  ToastActionAsHookContract
>;
export const toastAction: Prototype<ToastActionProps, ToastActionExposes> =
  toastActionProto as Prototype<ToastActionProps, ToastActionExposes>;
export const asToastClose: AsHookCaller<
  ToastCloseProps,
  ToastCloseExposes,
  ToastCloseAsHookContract
> = asToastCloseProto as unknown as AsHookCaller<
  ToastCloseProps,
  ToastCloseExposes,
  ToastCloseAsHookContract
>;
export const toastClose: Prototype<ToastCloseProps, ToastCloseExposes> =
  toastCloseProto as Prototype<ToastCloseProps, ToastCloseExposes>;
export default toastRoot;
export {
  TOAST_FAMILY,
  TOAST_CONTEXT,
  TOAST_POSITIONS,
  TOAST_TYPES,
  TOAST_SWIPE_DIRECTIONS,
} from './shared';
export type { ToastViewportContextValue } from './shared';
type Facts = ToastViewportContextValue;
/** The same key for a library that still reads it with the 0.3 API. */
export const TOAST_VIEWPORT_CONTEXT = toastViewportContext as unknown as ContextKey<
  Omit<Facts, 'openIds' | 'heights'> & { openIds: string[]; heights: number[] }
>;
export type * from './types';
