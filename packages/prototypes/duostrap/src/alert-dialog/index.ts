import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogContentExposes,
  AlertDialogMaskExposes,
  AlertDialogMaskProps,
  AlertDialogRootExposes,
  AlertDialogRootProps,
  AlertDialogTriggerExposes,
  AlertDialogActionExposes,
  AlertDialogCancelExposes,
  AlertDialogCancelProps,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogRootProto from './root.proto';
import alertDialogMaskProto from './mask.proto';
import alertDialogContentProto from './content.proto';
import alertDialogTriggerProto from './trigger.proto';
import alertDialogActionProto from './action.proto';
import alertDialogCancelProto from './cancel.proto';
import type {
  DuostrapAlertDialogTriggerProps,
  DuostrapAlertDialogActionProps,
  DuostrapAlertDialogContentProps,
} from './types';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import alertDialogFooterProto from './footer.proto';

export const alertDialogRoot: Prototype<AlertDialogRootProps, AlertDialogRootExposes> =
  alertDialogRootProto as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  DuostrapAlertDialogTriggerProps,
  AlertDialogTriggerExposes
>;
export const alertDialogContent: Prototype<
  DuostrapAlertDialogContentProps,
  AlertDialogContentExposes
> = alertDialogContentProto as Prototype<
  DuostrapAlertDialogContentProps,
  AlertDialogContentExposes
>;
export const alertDialogTitle: Prototype<AlertDialogTitleProps, AlertDialogTitleExposes> =
  alertDialogTitleProto as Prototype<AlertDialogTitleProps, AlertDialogTitleExposes>;
export const alertDialogDescription: Prototype<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes
> = alertDialogDescriptionProto as Prototype<
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes
>;
export const alertDialogCancel = alertDialogCancelProto as Prototype<
  AlertDialogCancelProps,
  AlertDialogCancelExposes
>;
export const alertDialogAction = alertDialogActionProto as Prototype<
  DuostrapAlertDialogActionProps,
  AlertDialogActionExposes
>;
export const alertDialogMask: Prototype<AlertDialogMaskProps, AlertDialogMaskExposes> =
  alertDialogMaskProto as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;
export default alertDialogRoot;
export type {
  DuostrapAlertDialogButtonVariant,
  DuostrapAlertDialogSize,
  DuostrapAlertDialogContentProps,
  DuostrapAlertDialogContentProps as AlertDialogContentProps,
  DuostrapAlertDialogTriggerProps,
  DuostrapAlertDialogTriggerProps as AlertDialogTriggerProps,
  DuostrapAlertDialogActionProps,
  DuostrapAlertDialogActionProps as AlertDialogActionProps,
} from './types';
export type {
  AlertDialogRootProps,
  AlertDialogRootExposes,
  AlertDialogTriggerExposes,
  AlertDialogContentExposes,
  AlertDialogTitleProps,
  AlertDialogTitleExposes,
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes,
  AlertDialogCancelProps,
  AlertDialogCancelExposes,
  AlertDialogActionExposes,
  AlertDialogMaskProps,
  AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export const alertDialogFooter: Prototype = alertDialogFooterProto as Prototype;
