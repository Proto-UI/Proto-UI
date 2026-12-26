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
import type {
  LiquidGlassAlertDialogTriggerProps,
  LiquidGlassAlertDialogActionProps,
} from './types';
import alertDialogTitleProto from './title.proto';
import alertDialogDescriptionProto from './description.proto';

export { default as alertDialogRoot } from './root.proto';
export const alertDialogTrigger = alertDialogTriggerProto as Prototype<
  LiquidGlassAlertDialogTriggerProps,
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
  LiquidGlassAlertDialogActionProps,
  AlertDialogActionExposes
>;
export { default as alertDialogMask } from './mask.proto';
export { default } from './root.proto';
export type {
  LiquidGlassAlertDialogMaterial,
  LiquidGlassAlertDialogSize,
  LiquidGlassAlertDialogProminence,
  LiquidGlassAlertDialogContentProps,
  LiquidGlassAlertDialogContentProps as AlertDialogContentProps,
  LiquidGlassAlertDialogTriggerProps,
  LiquidGlassAlertDialogTriggerProps as AlertDialogTriggerProps,
  LiquidGlassAlertDialogActionProps,
  LiquidGlassAlertDialogActionProps as AlertDialogActionProps,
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
