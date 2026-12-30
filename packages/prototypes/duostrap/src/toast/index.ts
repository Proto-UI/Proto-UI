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
  ToastRootExposes,
  ToastViewportProps,
  ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';
import toastRootProto, { type ToastRootProps } from './root.proto';
import toastViewportProto from './viewport.proto';
import toastTitleProto from './title.proto';
import toastDescriptionProto from './description.proto';
import toastActionProto from './action.proto';
import toastCloseProto from './close.proto';

export const toastRoot: Prototype<ToastRootProps, ToastRootExposes> =
  toastRootProto as unknown as Prototype<ToastRootProps, ToastRootExposes>;
export const toastViewport: Prototype<ToastViewportProps, ToastViewportExposes> =
  toastViewportProto as unknown as Prototype<ToastViewportProps, ToastViewportExposes>;
export const toastTitle: Prototype<ToastTitleProps, ToastTitleExposes> =
  toastTitleProto as Prototype<ToastTitleProps, ToastTitleExposes>;
export const toastDescription: Prototype<ToastDescriptionProps, ToastDescriptionExposes> =
  toastDescriptionProto as Prototype<ToastDescriptionProps, ToastDescriptionExposes>;
export const toastAction: Prototype<ToastActionProps, ToastActionExposes> =
  toastActionProto as Prototype<ToastActionProps, ToastActionExposes>;
export const toastClose: Prototype<ToastCloseProps, ToastCloseExposes> =
  toastCloseProto as Prototype<ToastCloseProps, ToastCloseExposes>;
export default toastRoot;
export type { DuostrapToastVariant, ToastRootProps } from './root.proto';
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
