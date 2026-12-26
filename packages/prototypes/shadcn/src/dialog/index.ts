import type { Prototype } from '@proto.ui/core';
import type { ShadcnStyleProps } from '../style-scope';
import dialogCloseProto from './close.proto';
import dialogContent from './content.proto';
import dialogCloseIconProto from './close-icon.proto';
import dialogDescriptionProto from './description.proto';
import dialogMask from './overlay.proto';
import dialogRoot from './root.proto';
import dialogTitleProto from './title.proto';
import dialogTriggerProto from './trigger.proto';
import dialogHeaderProto from './header.proto';
import dialogFooterProto from './footer.proto';
import type {
  ShadcnDialogCloseProps,
  ShadcnDialogCloseExposes,
  ShadcnDialogTriggerProps,
  ShadcnDialogTriggerExposes,
  ShadcnDialogDescriptionExposes,
  ShadcnDialogDescriptionProps,
  ShadcnDialogTitleExposes,
  ShadcnDialogTitleProps,
} from './types';

export type {
  ShadcnDialogRootProps,
  ShadcnDialogRootExposes,
  ShadcnDialogRootAsHookContract,
  ShadcnDialogTriggerProps,
  ShadcnDialogTriggerExposes,
  ShadcnDialogTriggerAsHookContract,
  ShadcnDialogMaskProps,
  ShadcnDialogMaskExposes,
  ShadcnDialogMaskAsHookContract,
  ShadcnDialogContentProps,
  ShadcnDialogContentExposes,
  ShadcnDialogContentAsHookContract,
  ShadcnDialogTitleProps,
  ShadcnDialogTitleExposes,
  ShadcnDialogTitleAsHookContract,
  ShadcnDialogDescriptionProps,
  ShadcnDialogDescriptionExposes,
  ShadcnDialogDescriptionAsHookContract,
  ShadcnDialogCloseProps,
  ShadcnDialogCloseExposes,
  ShadcnDialogCloseAsHookContract,
} from './types';

const dialogClose = dialogCloseProto as Prototype<ShadcnDialogCloseProps, ShadcnDialogCloseExposes>;
const dialogCloseIcon: Prototype<ShadcnDialogCloseProps, ShadcnDialogCloseExposes> =
  dialogCloseIconProto as Prototype<ShadcnDialogCloseProps, ShadcnDialogCloseExposes>;
const dialogTrigger = dialogTriggerProto as Prototype<
  ShadcnDialogTriggerProps,
  ShadcnDialogTriggerExposes
>;
const dialogTitle: Prototype<ShadcnDialogTitleProps, ShadcnDialogTitleExposes> =
  dialogTitleProto as Prototype<ShadcnDialogTitleProps, ShadcnDialogTitleExposes>;
const dialogDescription: Prototype<ShadcnDialogDescriptionProps, ShadcnDialogDescriptionExposes> =
  dialogDescriptionProto as Prototype<ShadcnDialogDescriptionProps, ShadcnDialogDescriptionExposes>;
const dialogHeader: Prototype<ShadcnStyleProps> = dialogHeaderProto as Prototype<ShadcnStyleProps>;
const dialogFooter: Prototype<ShadcnStyleProps> = dialogFooterProto as Prototype<ShadcnStyleProps>;

export {
  dialogRoot,
  dialogTrigger,
  dialogMask,
  dialogContent,
  dialogTitle,
  dialogDescription,
  dialogClose,
  dialogCloseIcon,
  dialogHeader,
  dialogFooter,
};

export { default as shadcnDialogRoot } from './root.proto';
export { dialogTrigger as shadcnDialogTrigger };
export { default as shadcnDialogMask } from './overlay.proto';
export { default as shadcnDialogContent } from './content.proto';
export { dialogTitle as shadcnDialogTitle };
export { dialogDescription as shadcnDialogDescription };
export { dialogClose as shadcnDialogClose };
export { dialogCloseIcon as shadcnDialogCloseIcon };
export { dialogHeader as shadcnDialogHeader };
export { dialogFooter as shadcnDialogFooter };
export { default as componentPreset, shadcnDialogComponentPreset } from './preset';
