import type { Prototype } from '@proto.ui/core';
import type {
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionProps,
  ToastTitleProps,
} from './types';
import type {
  ToastActionExposes,
  ToastCloseExposes,
  ToastDescriptionExposes,
  ToastTitleExposes,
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
  ToastRootExposes,
  ToastViewportExposes,
  ToastTitleExposes,
  ToastDescriptionExposes,
  ToastActionExposes,
  ToastCloseExposes,
} from '@proto.ui/prototypes-base/toast';
export type {
  ToastType,
  ToastRootProps,
  ToastViewportProps,
  ToastTitleProps,
  ToastDescriptionProps,
  ToastActionProps,
  ToastCloseProps,
} from './types';
