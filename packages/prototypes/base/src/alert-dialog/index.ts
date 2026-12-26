import type { AsHookCaller, Prototype } from '@proto.ui/core';
import alertDialogActionProto, {
  asAlertDialogAction as asAlertDialogActionProto,
} from './action.proto';
import alertDialogCancelProto, {
  asAlertDialogCancel as asAlertDialogCancelProto,
} from './cancel.proto';
import alertDialogTriggerProto, {
  asAlertDialogTrigger as asAlertDialogTriggerProto,
} from './trigger.proto';
import alertDialogRoot from './root.proto';
import alertDialogTitleProto, {
  asAlertDialogTitle as asAlertDialogTitleProto,
} from './title.proto';
import alertDialogDescriptionProto, {
  asAlertDialogDescription as asAlertDialogDescriptionProto,
} from './description.proto';
import type {
  AlertDialogTriggerAsHookContract,
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes,
  AlertDialogCancelAsHookContract,
  AlertDialogCancelProps,
  AlertDialogCancelExposes,
  AlertDialogActionAsHookContract,
  AlertDialogActionProps,
  AlertDialogActionExposes,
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
export const asAlertDialogTrigger = asAlertDialogTriggerProto as unknown as AsHookCaller<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes,
  AlertDialogTriggerAsHookContract
>;
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes
>;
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
export const asAlertDialogCancel = asAlertDialogCancelProto as unknown as AsHookCaller<
  AlertDialogCancelProps,
  AlertDialogCancelExposes,
  AlertDialogCancelAsHookContract
>;
export const alertDialogCancel = alertDialogCancelProto as Prototype<
  AlertDialogCancelProps,
  AlertDialogCancelExposes
>;

export default alertDialogRoot;

export const asAlertDialogAction = asAlertDialogActionProto as unknown as AsHookCaller<
  AlertDialogActionProps,
  AlertDialogActionExposes,
  AlertDialogActionAsHookContract
>;
export const alertDialogAction = alertDialogActionProto as Prototype<
  AlertDialogActionProps,
  AlertDialogActionExposes
>;
export type {
  AlertDialogActionProps,
  AlertDialogActionExposes,
  AlertDialogActionAsHookContract,
} from './types';
