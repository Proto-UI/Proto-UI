import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogContentExposes,
  AlertDialogMaskExposes,
  AlertDialogRootExposes,
  AlertDialogTriggerExposes,
  AlertDialogActionExposes,
  AlertDialogCancelExposes,
  AlertDialogDescriptionExposes,
  AlertDialogTitleExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogRootProto from './root.proto';
import alertDialogMaskProto from './mask.proto';
import alertDialogContentProto from './content.proto';
import alertDialogTriggerProto from './trigger.proto';
import alertDialogActionProto from './action.proto';
import alertDialogCancelProto from './cancel.proto';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import alertDialogHeaderProto from './header.proto';
import alertDialogFooterProto from './footer.proto';
import type {
  AlertDialogTriggerProps,
  ShadcnAlertDialogActionProps,
  ShadcnAlertDialogCancelProps,
  AlertDialogDescriptionProps,
  AlertDialogTitleProps,
  ShadcnAlertDialogFooterExposes,
  ShadcnAlertDialogFooterProps,
  ShadcnAlertDialogHeaderExposes,
  ShadcnAlertDialogHeaderProps,
  AlertDialogRootProps,
  AlertDialogMaskProps,
  AlertDialogContentProps,
} from './types';

export const alertDialogRoot: Prototype<AlertDialogRootProps, AlertDialogRootExposes> =
  alertDialogRootProto as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  AlertDialogTriggerProps,
  AlertDialogTriggerExposes
>;
export const alertDialogContent: Prototype<AlertDialogContentProps, AlertDialogContentExposes> =
  alertDialogContentProto as Prototype<AlertDialogContentProps, AlertDialogContentExposes>;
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
  ShadcnAlertDialogCancelProps,
  AlertDialogCancelExposes
>;
export const alertDialogAction = alertDialogActionProto as Prototype<
  ShadcnAlertDialogActionProps,
  AlertDialogActionExposes
>;
export const alertDialogMask: Prototype<AlertDialogMaskProps, AlertDialogMaskExposes> =
  alertDialogMaskProto as Prototype<AlertDialogMaskProps, AlertDialogMaskExposes>;
export default alertDialogRoot;
export type {
  AlertDialogRootExposes,
  AlertDialogTriggerExposes,
  AlertDialogContentExposes,
  AlertDialogTitleExposes,
  AlertDialogDescriptionExposes,
  AlertDialogCancelExposes,
  AlertDialogActionExposes,
  AlertDialogMaskExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export const alertDialogHeader: Prototype<
  ShadcnAlertDialogHeaderProps,
  ShadcnAlertDialogHeaderExposes
> = alertDialogHeaderProto as Prototype<
  ShadcnAlertDialogHeaderProps,
  ShadcnAlertDialogHeaderExposes
>;
export const alertDialogFooter: Prototype<
  ShadcnAlertDialogFooterProps,
  ShadcnAlertDialogFooterExposes
> = alertDialogFooterProto as Prototype<
  ShadcnAlertDialogFooterProps,
  ShadcnAlertDialogFooterExposes
>;
export type {
  ShadcnAlertDialogSize,
  ShadcnAlertDialogHeaderAlign,
  ShadcnAlertDialogActionVariant,
  ShadcnAlertDialogActionSize,
  AlertDialogRootProps,
  AlertDialogTriggerProps,
  AlertDialogContentProps,
  AlertDialogTitleProps,
  AlertDialogDescriptionProps,
  AlertDialogMaskProps,
  ShadcnAlertDialogActionProps,
  ShadcnAlertDialogActionProps as AlertDialogActionProps,
  ShadcnAlertDialogCancelProps,
  ShadcnAlertDialogCancelProps as AlertDialogCancelProps,
  ShadcnAlertDialogHeaderProps,
  ShadcnAlertDialogHeaderExposes,
  ShadcnAlertDialogFooterProps,
  ShadcnAlertDialogFooterExposes,
} from './types';
