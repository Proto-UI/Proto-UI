import type { Prototype } from '@proto.ui/core';
import type {
  DialogRootProps,
  DialogRootExposes,
  DialogContentProps,
  DialogContentExposes,
  DialogMaskProps,
  DialogMaskExposes,
  DialogCloseProps,
  DialogCloseExposes,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleExposes,
  DialogTitleProps,
  DialogTriggerExposes,
  DialogTriggerProps,
} from '@proto.ui/prototypes-base/dialog';
import dialogCloseProto from './close.proto';
import dialogCloseIconProto from './close-icon.proto';
import dialogTriggerProto from './trigger.proto';
import dialogTitleProto from './title.proto';
import dialogDescriptionProto from './description.proto';
import dialogHeaderProto from './header.proto';
import dialogFooterProto from './footer.proto';
import dialogRootProto from './root.proto';
import dialogContentProto from './content.proto';
import dialogMaskProto from './mask.proto';

export const dialogRoot = dialogRootProto as Prototype<DialogRootProps, DialogRootExposes>;
export const dialogTrigger: Prototype<DialogTriggerProps, DialogTriggerExposes> =
  dialogTriggerProto as Prototype<DialogTriggerProps, DialogTriggerExposes>;
export const dialogMask = dialogMaskProto as Prototype<DialogMaskProps, DialogMaskExposes>;
export const dialogContent = dialogContentProto as Prototype<
  DialogContentProps,
  DialogContentExposes
>;
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export const dialogClose = dialogCloseProto as Prototype<DialogCloseProps, DialogCloseExposes>;
export const dialogCloseIcon: Prototype<DialogCloseProps, DialogCloseExposes> =
  dialogCloseIconProto as Prototype<DialogCloseProps, DialogCloseExposes>;
export const dialogHeader: Prototype = dialogHeaderProto as Prototype;
export const dialogFooter: Prototype = dialogFooterProto as Prototype;
export default dialogRoot;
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
