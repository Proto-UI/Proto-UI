import type { Prototype } from '@proto.ui/core';
import type {
  DialogCloseProps,
  DialogCloseExposes,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleExposes,
  DialogTitleProps,
} from '@proto.ui/prototypes-base/dialog';
import dialogCloseProto from './close.proto';
import dialogTitleProto from './title.proto';
import dialogDescriptionProto from './description.proto';
import dialogHeaderProto from './header.proto';
import dialogFooterProto from './footer.proto';

export { default as dialogRoot } from './root.proto';
export { default as dialogTrigger } from './trigger.proto';
export { default as dialogMask } from './mask.proto';
export { default as dialogContent } from './content.proto';
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export const dialogClose = dialogCloseProto as Prototype<DialogCloseProps, DialogCloseExposes>;
export { default as dialogCloseIcon } from './close-icon.proto';
export const dialogHeader: Prototype = dialogHeaderProto as Prototype;
export const dialogFooter: Prototype = dialogFooterProto as Prototype;
export { default } from './root.proto';
export type {
  DialogRootProps,
  DialogRootExposes,
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogMaskProps,
  DialogMaskExposes,
  DialogContentProps,
  DialogContentExposes,
  DialogTitleProps,
  DialogTitleExposes,
  DialogDescriptionProps,
  DialogDescriptionExposes,
  DialogCloseProps,
  DialogCloseExposes,
} from '@proto.ui/prototypes-base/dialog';
