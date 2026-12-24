import type { AsHookCaller, Prototype } from '@proto.ui/core';
import alertDialogRoot from './root.proto';
import alertDialogTitleProto, {
  asAlertDialogTitle as asAlertDialogTitleProto,
} from './title.proto';
import alertDialogDescriptionProto, {
  asAlertDialogDescription as asAlertDialogDescriptionProto,
} from './description.proto';
import type {
  AlertDialogDescriptionAsHookContract,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleAsHookContract,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
} from './types';

export type {
  AlertDialogCancelAsHookContract,
  AlertDialogCancelExposes,
  AlertDialogCancelProps,
  AlertDialogContentAsHookContract,
  AlertDialogContentExposes,
  AlertDialogContentHandles,
  AlertDialogContentProps,
  AlertDialogDescriptionAsHookContract,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogMaskAsHookContract,
  AlertDialogMaskExposes,
  AlertDialogMaskHandles,
  AlertDialogMaskProps,
  AlertDialogRootAsHookContract,
  AlertDialogRootExposes,
  AlertDialogRootProps,
  AlertDialogTitleAsHookContract,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
  AlertDialogTriggerAsHookContract,
  AlertDialogTriggerExposes,
  AlertDialogTriggerProps,
} from './types';
export type { AlertDialogContextValue } from './shared';

export { ALERT_DIALOG_CONTEXT, ALERT_DIALOG_FAMILY } from './shared';
export { asAlertDialogRoot, default as alertDialogRoot } from './root.proto';
export { asAlertDialogTrigger, default as alertDialogTrigger } from './trigger.proto';
export { asAlertDialogMask, default as alertDialogMask } from './overlay.proto';
export { asAlertDialogContent, default as alertDialogContent } from './content.proto';
export const asAlertDialogTitle: AsHookCaller<
  AlertDialogTitleProps,
  AlertDialogTitleExposes,
  AlertDialogTitleAsHookContract
> = asAlertDialogTitleProto as unknown as AsHookCaller<
  AlertDialogTitleProps,
  AlertDialogTitleExposes,
  AlertDialogTitleAsHookContract
>;
export const alertDialogTitle: Prototype<AlertDialogTitleProps, AlertDialogTitleExposes> =
  alertDialogTitleProto as Prototype<AlertDialogTitleProps, AlertDialogTitleExposes>;
export const asAlertDialogDescription: AsHookCaller<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionAsHookContract
> = asAlertDialogDescriptionProto as unknown as AsHookCaller<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionAsHookContract
>;
export const alertDialogDescription: Prototype<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes
> = alertDialogDescriptionProto as Prototype<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes
>;
export { asAlertDialogCancel, default as alertDialogCancel } from './cancel.proto';

export default alertDialogRoot;

export { asAlertDialogAction, default as alertDialogAction } from './action.proto';
export type {
  AlertDialogActionProps,
  AlertDialogActionExposes,
  AlertDialogActionAsHookContract,
} from './types';
