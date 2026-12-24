import type { Prototype } from '@proto.ui/core';
import type { ShadcnStyleProps } from '../style-scope';
import dialogClose from './close.proto';
import dialogContent from './content.proto';
import dialogCloseIcon from './close-icon.proto';
import dialogDescriptionProto from './description.proto';
import dialogMask from './overlay.proto';
import dialogRoot from './root.proto';
import dialogTitleProto from './title.proto';
import dialogTrigger from './trigger.proto';
import dialogHeaderProto from './header.proto';
import dialogFooterProto from './footer.proto';
import type {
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
export { default as shadcnDialogTrigger } from './trigger.proto';
export { default as shadcnDialogMask } from './overlay.proto';
export { default as shadcnDialogContent } from './content.proto';
export { dialogTitle as shadcnDialogTitle };
export { dialogDescription as shadcnDialogDescription };
export { default as shadcnDialogClose } from './close.proto';
export { default as shadcnDialogCloseIcon } from './close-icon.proto';
export { dialogHeader as shadcnDialogHeader };
export { dialogFooter as shadcnDialogFooter };
export { default as componentPreset, shadcnDialogComponentPreset } from './preset';
