import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogTriggerExposes,
  AlertDialogActionExposes,
  AlertDialogCancelExposes,
  AlertDialogCancelProps,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogTriggerProto from './trigger.proto';
import alertDialogActionProto from './action.proto';
import alertDialogCancelProto from './cancel.proto';
import type { DuostrapAlertDialogTriggerProps, DuostrapAlertDialogActionProps } from './types';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import alertDialogFooterProto from './footer.proto';

export { default as alertDialogRoot } from './root.proto';
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  DuostrapAlertDialogTriggerProps,
  AlertDialogTriggerExposes
>;
export { default as alertDialogContent } from './content.proto';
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
export { default as alertDialogMask } from './mask.proto';
export { default } from './root.proto';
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
