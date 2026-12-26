import type { Prototype } from '@proto.ui/core';
import type {
  DialogCloseExposes,
  DialogCloseProps,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleExposes,
  DialogTitleProps,
  DialogTriggerExposes,
  DialogTriggerProps,
} from '@proto.ui/prototypes-base/dialog';
import dialogTriggerProto from './trigger.proto';
import dialogCloseProto from './close.proto';
import dialogTitleProto from './title.proto';
import dialogDescriptionProto from './description.proto';

export type LiquidGlassDialogTriggerProps = DialogTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

export type LiquidGlassDialogCloseProps = DialogCloseProps & {
  prominence?: 'regular' | 'prominent' | 'destructive';
};

export { default as dialogRoot } from './root.proto';
export const dialogTrigger: Prototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes> =
  dialogTriggerProto as Prototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes>;
export { default as dialogContent } from './content.proto';
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export const dialogClose: Prototype<LiquidGlassDialogCloseProps, DialogCloseExposes> =
  dialogCloseProto as Prototype<LiquidGlassDialogCloseProps, DialogCloseExposes>;
export { default as dialogMask } from './mask.proto';
export { default } from './root.proto';
export type { LiquidGlassDialogContentProps } from './content.proto';
export type {
  DialogRootProps,
  DialogRootExposes,
  DialogTriggerProps,
  DialogTriggerExposes,
  DialogContentProps,
  DialogContentExposes,
  DialogTitleProps,
  DialogTitleExposes,
  DialogDescriptionProps,
  DialogDescriptionExposes,
  DialogCloseProps,
  DialogCloseExposes,
  DialogMaskProps,
  DialogMaskExposes,
} from '@proto.ui/prototypes-base/dialog';
