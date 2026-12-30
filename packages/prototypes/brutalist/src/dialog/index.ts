import type { Prototype } from '@proto.ui/core';
import dialogCloseProto from './close.proto';
import dialogContent from './content.proto';
import dialogCloseIconProto from './close-icon.proto';
import dialogDescriptionProto from './description.proto';
import dialogMask from './overlay.proto';
import dialogRootProto from './root.proto';
import dialogTitleProto from './title.proto';
import dialogTriggerProto from './trigger.proto';
import dialogHeaderProto from './header.proto';
import dialogFooterProto from './footer.proto';
import type {
  BrutalistDialogRootProps,
  BrutalistDialogRootExposes,
  BrutalistDialogCloseProps,
  BrutalistDialogCloseExposes,
  BrutalistDialogDescriptionExposes,
  BrutalistDialogDescriptionProps,
  BrutalistDialogTitleExposes,
  BrutalistDialogTitleProps,
  BrutalistDialogTriggerExposes,
  BrutalistDialogTriggerProps,
} from './types';

export type {
  BrutalistDialogRootProps,
  BrutalistDialogRootExposes,
  BrutalistDialogRootAsHookContract,
  BrutalistDialogTriggerProps,
  BrutalistDialogTriggerExposes,
  BrutalistDialogTriggerAsHookContract,
  BrutalistDialogMaskProps,
  BrutalistDialogMaskExposes,
  BrutalistDialogMaskAsHookContract,
  BrutalistDialogContentProps,
  BrutalistDialogContentExposes,
  BrutalistDialogContentAsHookContract,
  BrutalistDialogTitleProps,
  BrutalistDialogTitleExposes,
  BrutalistDialogTitleAsHookContract,
  BrutalistDialogDescriptionProps,
  BrutalistDialogDescriptionExposes,
  BrutalistDialogDescriptionAsHookContract,
  BrutalistDialogCloseProps,
  BrutalistDialogCloseExposes,
  BrutalistDialogCloseAsHookContract,
} from './types';

const dialogRoot: Prototype<BrutalistDialogRootProps, BrutalistDialogRootExposes> =
  dialogRootProto as Prototype<BrutalistDialogRootProps, BrutalistDialogRootExposes>;
const dialogTrigger = dialogTriggerProto as Prototype<
  BrutalistDialogTriggerProps,
  BrutalistDialogTriggerExposes
>;
const dialogCloseIcon = dialogCloseIconProto as Prototype<
  BrutalistDialogCloseProps,
  BrutalistDialogCloseExposes
>;
const dialogClose = dialogCloseProto as Prototype<
  BrutalistDialogCloseProps,
  BrutalistDialogCloseExposes
>;
const dialogTitle: Prototype<BrutalistDialogTitleProps, BrutalistDialogTitleExposes> =
  dialogTitleProto as Prototype<BrutalistDialogTitleProps, BrutalistDialogTitleExposes>;
const dialogDescription: Prototype<
  BrutalistDialogDescriptionProps,
  BrutalistDialogDescriptionExposes
> = dialogDescriptionProto as Prototype<
  BrutalistDialogDescriptionProps,
  BrutalistDialogDescriptionExposes
>;
const dialogHeader: Prototype = dialogHeaderProto as Prototype;
const dialogFooter: Prototype = dialogFooterProto as Prototype;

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

export { dialogRoot as brutalistDialogRoot };
export { dialogTrigger as brutalistDialogTrigger };
export { default as brutalistDialogMask } from './overlay.proto';
export { default as brutalistDialogContent } from './content.proto';
export { dialogTitle as brutalistDialogTitle };
export { dialogDescription as brutalistDialogDescription };
export { dialogClose as brutalistDialogClose };
export { dialogCloseIcon as brutalistDialogCloseIcon };
export { dialogHeader as brutalistDialogHeader };
export { dialogFooter as brutalistDialogFooter };
