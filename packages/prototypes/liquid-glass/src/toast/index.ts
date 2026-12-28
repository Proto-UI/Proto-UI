import type { Prototype } from '@proto.ui/core';
import type {
  ToastActionExposes,
  ToastCloseExposes,
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionExposes,
  ToastDescriptionProps,
  ToastTitleExposes,
  ToastTitleProps,
} from '@proto.ui/prototypes-base/toast';
import toastTitleProto from './title.proto';
import toastDescriptionProto from './description.proto';
import toastActionProto from './action.proto';
import toastCloseProto from './close.proto';

export { default as toastRoot } from './root.proto';
export { default as toastViewport } from './viewport.proto';
export const toastTitle: Prototype<ToastTitleProps, ToastTitleExposes> =
  toastTitleProto as Prototype<ToastTitleProps, ToastTitleExposes>;
export const toastDescription: Prototype<ToastDescriptionProps, ToastDescriptionExposes> =
  toastDescriptionProto as Prototype<ToastDescriptionProps, ToastDescriptionExposes>;
export const toastAction: Prototype<ToastActionProps, ToastActionExposes> =
  toastActionProto as Prototype<ToastActionProps, ToastActionExposes>;
export const toastClose: Prototype<ToastCloseProps, ToastCloseExposes> =
  toastCloseProto as Prototype<ToastCloseProps, ToastCloseExposes>;
export { default } from './root.proto';
export type {
  LiquidGlassToastMaterial,
  LiquidGlassToastProminence,
  ToastRootProps,
} from './root.proto';
export type {
  ToastRootExposes,
  ToastViewportProps,
  ToastViewportExposes,
  ToastTitleProps,
  ToastTitleExposes,
  ToastDescriptionProps,
  ToastDescriptionExposes,
  ToastActionProps,
  ToastActionExposes,
  ToastCloseProps,
  ToastCloseExposes,
} from '@proto.ui/prototypes-base/toast';
