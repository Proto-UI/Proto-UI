import type { Prototype } from '@proto.ui/core';
import type { ToastDescriptionProps, ToastTitleProps } from './types';
import type { ToastDescriptionExposes, ToastTitleExposes } from '@proto.ui/prototypes-base/toast';
import toastTitleProto from './title.proto';
import toastDescriptionProto from './description.proto';

export { default as toastRoot } from './root.proto';
export { default as toastViewport } from './viewport.proto';
export const toastTitle: Prototype<ToastTitleProps, ToastTitleExposes> =
  toastTitleProto as Prototype<ToastTitleProps, ToastTitleExposes>;
export const toastDescription: Prototype<ToastDescriptionProps, ToastDescriptionExposes> =
  toastDescriptionProto as Prototype<ToastDescriptionProps, ToastDescriptionExposes>;
export { default as toastAction } from './action.proto';
export { default as toastClose } from './close.proto';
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
