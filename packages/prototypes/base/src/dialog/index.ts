import type { AsHookCaller, Prototype } from '@proto.ui/core';
import dialogRootProto, { asDialogRoot as asDialogRootProto } from './root.proto';
import dialogMaskProto, { asDialogMask as asDialogMaskProto } from './overlay.proto';
import dialogContentProto, { asDialogContent as asDialogContentProto } from './content.proto';
import dialogTitleProto, { asDialogTitle as asDialogTitleProto } from './title.proto';
import dialogDescriptionProto, {
  asDialogDescription as asDialogDescriptionProto,
} from './description.proto';
import dialogTriggerProto, { asDialogTrigger as asDialogTriggerProto } from './trigger.proto';
import dialogCloseProto, { asDialogClose as asDialogCloseProto } from './close.proto';
import type {
  DialogContentAsHookContract,
  DialogContentExposes,
  DialogContentProps,
  DialogMaskAsHookContract,
  DialogMaskExposes,
  DialogMaskProps,
  DialogRootAsHookContract,
  DialogRootExposes,
  DialogRootProps,
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogTriggerAsHookContract,
  DialogCloseProps,
  DialogCloseExposes,
  DialogCloseAsHookContract,
  DialogDescriptionAsHookContract,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleAsHookContract,
  DialogTitleExposes,
  DialogTitleProps,
} from './types';

export type {
  DialogCloseAsHookContract,
  DialogCloseExposes,
  DialogCloseProps,
  DialogContentAsHookContract,
  DialogContentExposes,
  DialogContentProps,
  DialogDescriptionAsHookContract,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogMaskAsHookContract,
  DialogMaskExposes,
  DialogMaskProps,
  DialogRootAsHookContract,
  DialogRootExposes,
  DialogRootProps,
  DialogTitleAsHookContract,
  DialogTitleExposes,
  DialogTitleProps,
  DialogTriggerAsHookContract,
  DialogTriggerExposes,
  DialogTriggerProps,
} from './types';
export type { DialogContextValue } from './authoring';

export { DIALOG_CONTEXT, DIALOG_FAMILY } from './authoring';
export const asDialogRoot: AsHookCaller<
  DialogRootProps,
  DialogRootExposes,
  DialogRootAsHookContract
> = asDialogRootProto as unknown as AsHookCaller<
  DialogRootProps,
  DialogRootExposes,
  DialogRootAsHookContract
>;
export const dialogRoot: Prototype<DialogRootProps, DialogRootExposes> =
  dialogRootProto as Prototype<DialogRootProps, DialogRootExposes>;
export const asDialogTrigger = asDialogTriggerProto as unknown as AsHookCaller<
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogTriggerAsHookContract
>;
export const dialogTrigger = dialogTriggerProto as Prototype<
  DialogTriggerProps,
  DialogTriggerExposes
>;
export const asDialogMask: AsHookCaller<
  DialogMaskProps,
  DialogMaskExposes,
  DialogMaskAsHookContract
> = asDialogMaskProto as unknown as AsHookCaller<
  DialogMaskProps,
  DialogMaskExposes,
  DialogMaskAsHookContract
>;
export const dialogMask: Prototype<DialogMaskProps, DialogMaskExposes> =
  dialogMaskProto as Prototype<DialogMaskProps, DialogMaskExposes>;
export const asDialogContent: AsHookCaller<
  DialogContentProps,
  DialogContentExposes,
  DialogContentAsHookContract
> = asDialogContentProto as unknown as AsHookCaller<
  DialogContentProps,
  DialogContentExposes,
  DialogContentAsHookContract
>;
export const dialogContent: Prototype<DialogContentProps, DialogContentExposes> =
  dialogContentProto as Prototype<DialogContentProps, DialogContentExposes>;
export const asDialogTitle: AsHookCaller<
  DialogTitleProps,
  DialogTitleExposes,
  DialogTitleAsHookContract
> = asDialogTitleProto as unknown as AsHookCaller<
  DialogTitleProps,
  DialogTitleExposes,
  DialogTitleAsHookContract
>;
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const asDialogDescription: AsHookCaller<
  DialogDescriptionProps,
  DialogDescriptionExposes,
  DialogDescriptionAsHookContract
> = asDialogDescriptionProto as unknown as AsHookCaller<
  DialogDescriptionProps,
  DialogDescriptionExposes,
  DialogDescriptionAsHookContract
>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export const asDialogClose = asDialogCloseProto as unknown as AsHookCaller<
  DialogCloseProps,
  DialogCloseExposes,
  DialogCloseAsHookContract
>;
export const dialogClose = dialogCloseProto as Prototype<DialogCloseProps, DialogCloseExposes>;

export default dialogRoot;
