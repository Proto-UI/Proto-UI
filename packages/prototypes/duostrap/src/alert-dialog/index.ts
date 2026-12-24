import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import alertDialogFooterProto from './footer.proto';

export { default as alertDialogRoot } from './root.proto';
export { default as alertDialogTrigger } from './trigger.proto';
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
export { default as alertDialogCancel } from './cancel.proto';
export { default as alertDialogAction } from './action.proto';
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
