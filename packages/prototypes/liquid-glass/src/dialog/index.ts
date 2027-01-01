import type { Prototype } from '@proto.ui/core';
import type {
  DialogRootProps,
  DialogRootExposes,
  DialogMaskProps,
  DialogMaskExposes,
  DialogContentProps,
  DialogContentExposes,
  DialogCloseExposes,
  DialogCloseProps,
  DialogDescriptionExposes,
  DialogDescriptionProps,
  DialogTitleExposes,
  DialogTitleProps,
  DialogTriggerExposes,
  DialogTriggerProps,
} from '@proto.ui/prototypes-base/dialog';
import dialogRootProto from './root.proto';
import dialogMaskProto from './mask.proto';
import dialogContentProto from './content.proto';
import dialogTriggerProto from './trigger.proto';
import dialogCloseProto from './close.proto';
import dialogTitleProto from './title.proto';
import dialogDescriptionProto from './description.proto';

export type LiquidGlassDialogContentProps = DialogContentProps & { material?: 'auto' | 'opaque' };

export type LiquidGlassDialogTriggerProps = DialogTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

export type LiquidGlassDialogCloseProps = DialogCloseProps & {
  prominence?: 'regular' | 'prominent' | 'destructive';
};

export const dialogRoot: Prototype<DialogRootProps, DialogRootExposes> =
  dialogRootProto as Prototype<DialogRootProps, DialogRootExposes>;
export const dialogTrigger: Prototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes> =
  dialogTriggerProto as Prototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes>;
export const dialogContent: Prototype<LiquidGlassDialogContentProps, DialogContentExposes> =
  dialogContentProto as Prototype<LiquidGlassDialogContentProps, DialogContentExposes>;
export const dialogTitle: Prototype<DialogTitleProps, DialogTitleExposes> =
  dialogTitleProto as Prototype<DialogTitleProps, DialogTitleExposes>;
export const dialogDescription: Prototype<DialogDescriptionProps, DialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<DialogDescriptionProps, DialogDescriptionExposes>;
export const dialogClose: Prototype<LiquidGlassDialogCloseProps, DialogCloseExposes> =
  dialogCloseProto as Prototype<LiquidGlassDialogCloseProps, DialogCloseExposes>;
export const dialogMask: Prototype<DialogMaskProps, DialogMaskExposes> =
  dialogMaskProto as Prototype<DialogMaskProps, DialogMaskExposes>;
export default dialogRoot;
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
