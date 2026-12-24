import type { AsHookCaller, Prototype } from '@proto.ui/core';
import dialogRoot from './root.proto';
import dialogTitleProto, { asDialogTitle as asDialogTitleProto } from './title.proto';
import dialogDescriptionProto, {
  asDialogDescription as asDialogDescriptionProto,
} from './description.proto';
import type {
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
  DialogContentHandles,
  DialogContentProps,
  DialogDescriptionAsHookContract,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogMaskAsHookContract,
  DialogMaskExposes,
  DialogMaskHandles,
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
export type { DialogContextValue } from './shared';

export { DIALOG_CONTEXT, DIALOG_FAMILY } from './shared';
export { asDialogRoot, default as dialogRoot } from './root.proto';
export { asDialogTrigger, default as dialogTrigger } from './trigger.proto';
export { asDialogMask, default as dialogMask } from './overlay.proto';
export { asDialogContent, default as dialogContent } from './content.proto';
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
export { asDialogClose, default as dialogClose } from './close.proto';

export default dialogRoot;
