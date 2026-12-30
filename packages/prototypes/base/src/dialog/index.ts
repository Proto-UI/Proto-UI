import type { AsHookCaller, Prototype } from '@proto.ui/core';
import dialogRootProto, { asDialogRoot as asDialogRootProto } from './root.proto';
import dialogContentProto, { asDialogContent as content } from './content.proto';
import dialogMaskProto, { asDialogMask as asDialogMaskProto } from './overlay.proto';
import { projectHook, projectMask } from './projection';
import type {
  DialogContentAsHookContract,
  DialogContentExposes,
  DialogContentHandles,
  DialogContentProps,
  DialogMaskAsHookContract,
  DialogMaskExposes,
  DialogMaskHandles,
  DialogMaskProps,
  DialogRootAsHookContract,
  DialogRootExposes,
  DialogRootProps,
} from './types';
import dialogTitleProto, { asDialogTitle as asDialogTitleProto } from './title.proto';
import dialogDescriptionProto, {
  asDialogDescription as asDialogDescriptionProto,
} from './description.proto';
import dialogTriggerProto, { asDialogTrigger as asDialogTriggerProto } from './trigger.proto';
import dialogCloseProto, { asDialogClose as asDialogCloseProto } from './close.proto';
import type {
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
export const asDialogRoot = asDialogRootProto as unknown as AsHookCaller<
  DialogRootProps,
  DialogRootExposes,
  DialogRootAsHookContract
>;
export const dialogRoot = dialogRootProto as Prototype<DialogRootProps, DialogRootExposes>;
export const asDialogTrigger = asDialogTriggerProto as unknown as AsHookCaller<
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogTriggerAsHookContract
>;
export const dialogTrigger = dialogTriggerProto as Prototype<
  DialogTriggerProps,
  DialogTriggerExposes
>;
export const asDialogMask = projectMask(asDialogMaskProto) as unknown as AsHookCaller<
  DialogMaskProps,
  DialogMaskExposes,
  DialogMaskAsHookContract,
  DialogMaskHandles
>;
export const dialogMask = dialogMaskProto as Prototype<DialogMaskProps, DialogMaskExposes>;
export const asDialogContent = projectHook(content, ({ stateHandles, asTransition }) => ({
  stateHandles,
  asTransition,
})) as unknown as AsHookCaller<
  DialogContentProps,
  DialogContentExposes,
  DialogContentAsHookContract,
  DialogContentHandles
>;
export const dialogContent = dialogContentProto as Prototype<
  DialogContentProps,
  DialogContentExposes
>;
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
