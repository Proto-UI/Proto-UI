import type { Prototype } from '@proto.ui/core';
import type {
  AlertDialogDescriptionExposes,
  AlertDialogDescriptionProps,
  AlertDialogTitleExposes,
  AlertDialogTitleProps,
} from '@proto.ui/prototypes-base/alert-dialog';
import alertDialogHeaderProto from './header.proto';
import alertDialogFooterProto from './footer.proto';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';
import type {
  BrutalistAlertDialogFooterExposes,
  BrutalistAlertDialogFooterProps,
  BrutalistAlertDialogHeaderExposes,
  BrutalistAlertDialogHeaderProps,
} from './types';

export { default as alertDialogRoot } from './root.proto';
export { default as alertDialogTrigger } from './trigger.proto';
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
export { default as alertDialogCancel } from './cancel.proto';
export { default as alertDialogAction } from './action.proto';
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
