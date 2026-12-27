import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogActionExposes,
  AlertDialogActionProps,
  AlertDialogCancelExposes,
  AlertDialogCancelProps,
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
  AlertDialogTriggerExposes,
  AlertDialogTriggerProps,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogHeaderProto from './header.proto';
import alertDialogFooterProto from './footer.proto';
import alertDialogTriggerProto from './trigger.proto';
import alertDialogActionProto from './action.proto';
import alertDialogCancelProto from './cancel.proto';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import type {
  BrutalistAlertDialogFooterExposes,
  BrutalistAlertDialogFooterProps,
  BrutalistAlertDialogHeaderExposes,
  BrutalistAlertDialogHeaderProps,
} from './types';

export { default as alertDialogRoot } from './root.proto';
export const alertDialogTrigger: Prototype<AlertDialogTriggerProps, AlertDialogTriggerExposes> =
  alertDialogTriggerProto as Prototype<AlertDialogTriggerProps, AlertDialogTriggerExposes>;
export { default as alertDialogContent } from './content.proto';
export const alertDialogHeader: Prototype<
  BrutalistAlertDialogHeaderProps,
  BrutalistAlertDialogHeaderExposes
> = alertDialogHeaderProto as Prototype<
  BrutalistAlertDialogHeaderProps,
  BrutalistAlertDialogHeaderExposes
>;
export const alertDialogFooter: Prototype<
  BrutalistAlertDialogFooterProps,
  BrutalistAlertDialogFooterExposes
> = alertDialogFooterProto as Prototype<
  BrutalistAlertDialogFooterProps,
  BrutalistAlertDialogFooterExposes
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
  AlertDialogActionProps,
  AlertDialogActionExposes
>;
export { default as alertDialogMask } from './mask.proto';
export { default } from './root.proto';
export type {
  BrutalistAlertDialogSize,
  BrutalistAlertDialogContentProps,
  BrutalistAlertDialogContentProps as AlertDialogContentProps,
  BrutalistAlertDialogHeaderProps,
  BrutalistAlertDialogHeaderExposes,
  BrutalistAlertDialogFooterProps,
  BrutalistAlertDialogFooterExposes,
} from './types';
export type {
  AlertDialogRootProps,
  AlertDialogRootExposes,
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes,
  AlertDialogContentExposes,
  AlertDialogTitleProps,
  AlertDialogTitleExposes,
  AlertDialogDescriptionProps,
  AlertDialogDescriptionExposes,
  AlertDialogCancelProps,
  AlertDialogCancelExposes,
  AlertDialogActionProps,
  AlertDialogActionExposes,
  AlertDialogMaskProps,
  AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
