import type { Prototype } from '@proto.ui/core';
import type {
  ToastActionProps,
  ToastCloseProps,
  ToastDescriptionProps,
  ToastRootProps,
  ToastTitleProps,
  ToastViewportProps,
} from './types';
import type {
  ToastActionExposes,
  ToastCloseExposes,
  ToastDescriptionExposes,
  ToastRootExposes,
  ToastTitleExposes,
  ToastViewportExposes,
} from '@proto.ui/prototypes-base/toast';
import toastRootProto from './root.proto';
import toastViewportProto from './viewport.proto';
import toastTitleProto from './title.proto';
import toastDescriptionProto from './description.proto';
import toastActionProto from './action.proto';
import toastCloseProto from './close.proto';

export const toastRoot = toastRootProto as unknown as Prototype<ToastRootProps, ToastRootExposes>;
export const toastViewport = toastViewportProto as unknown as Prototype<
  ToastViewportProps,
  ToastViewportExposes
>;
export default toastRoot;
export const toastTitle: Prototype<ToastTitleProps, ToastTitleExposes> =
  toastTitleProto as Prototype<ToastTitleProps, ToastTitleExposes>;
export const toastDescription: Prototype<ToastDescriptionProps, ToastDescriptionExposes> =
  toastDescriptionProto as Prototype<ToastDescriptionProps, ToastDescriptionExposes>;
export const toastAction: Prototype<ToastActionProps, ToastActionExposes> =
  toastActionProto as Prototype<ToastActionProps, ToastActionExposes>;
export const toastClose: Prototype<ToastCloseProps, ToastCloseExposes> =
  toastCloseProto as Prototype<ToastCloseProps, ToastCloseExposes>;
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
