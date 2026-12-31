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
import alertDialogRootProto, { asAlertDialogRoot as asAlertDialogRootProto } from './root.proto';
import alertDialogMaskProto, { asAlertDialogMask as asAlertDialogMaskProto } from './overlay.proto';
import alertDialogContentProto, {
  asAlertDialogContent as asAlertDialogContentProto,
} from './content.proto';
import alertDialogTitleProto, {
  asAlertDialogTitle as asAlertDialogTitleProto,
} from './title.proto';
import alertDialogDescriptionProto, {
  asAlertDialogDescription as asAlertDialogDescriptionProto,
} from './description.proto';
import type {
  AlertDialogContentAsHookContract,
  AlertDialogContentExposes,
  AlertDialogContentProps,
  AlertDialogMaskAsHookContract,
  AlertDialogMaskExposes,
  AlertDialogMaskProps,
  AlertDialogRootAsHookContract,
  AlertDialogRootExposes,
  AlertDialogRootProps,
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
  AlertDialogContentProps,
  AlertDialogDescriptionAsHookContract,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogMaskAsHookContract,
  AlertDialogMaskExposes,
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
export type { AlertDialogContextValue } from './authoring';

export { ALERT_DIALOG_CONTEXT, ALERT_DIALOG_FAMILY } from './authoring';
export const asAlertDialogRoot: AsHookCaller<
  AlertDialogRootProps,
  AlertDialogRootExposes,
  AlertDialogRootAsHookContract
> = asAlertDialogRootProto as unknown as AsHookCaller<
  AlertDialogRootProps,
  AlertDialogRootExposes,
  AlertDialogRootAsHookContract
>;
export const alertDialogRoot: Prototype<AlertDialogRootProps, AlertDialogRootExposes> =
  alertDialogRootProto as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;
export const asAlertDialogTrigger = asAlertDialogTriggerProto as unknown as AsHookCaller<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes,
  AlertDialogTriggerAsHookContract
>;
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes
>;
export const asAlertDialogMask: AsHookCaller<
  AlertDialogMaskProps,
  AlertDialogMaskExposes,
  AlertDialogMaskAsHookContract
> = asAlertDialogMaskProto as unknown as AsHookCaller<
  AlertDialogMaskProps,
  AlertDialogMaskExposes,
  AlertDialogMaskAsHookContract
>;
export const alertDialogMask: Prototype<AlertDialogMaskProps, AlertDialogMaskExposes> =
  alertDialogMaskProto as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;
export const asAlertDialogContent: AsHookCaller<
  AlertDialogContentProps,
  AlertDialogContentExposes,
  AlertDialogContentAsHookContract
> = asAlertDialogContentProto as unknown as AsHookCaller<
  AlertDialogContentProps,
  AlertDialogContentExposes,
  AlertDialogContentAsHookContract
>;
export const alertDialogContent: Prototype<AlertDialogContentProps, AlertDialogContentExposes> =
  alertDialogContentProto as Prototype<AlertDialogContentProps, AlertDialogContentExposes>;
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
