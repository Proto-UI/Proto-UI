import type { Prototype } from '@proto.ui/core';
import type {
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleExposes,
  DialogTitleProps,
} from '@proto.ui/prototypes-base/dialog';
import dialogTitleProto from './title.proto';
import dialogDescriptionProto from './description.proto';

export { default as dialogRoot } from './root.proto';
export { default as dialogTrigger } from './trigger.proto';
export { default as dialogContent } from './content.proto';
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export { default as dialogClose } from './close.proto';
export { default as dialogMask } from './mask.proto';
export { default } from './root.proto';
export type { LiquidGlassDialogContentProps } from './content.proto';
export type { LiquidGlassDialogTriggerProps } from './trigger.proto';
export type { LiquidGlassDialogCloseProps } from './close.proto';
export type {
  DialogRootProps,
  DialogRootExposes,
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogContentProps,
  DialogContentExposes,
  DialogTitleProps,
  DialogTitleExposes,
  DialogDescriptionProps,
  DialogDescriptionExposes,
  DialogCloseProps,
  DialogCloseExposes,
  DialogMaskProps,
  DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';
