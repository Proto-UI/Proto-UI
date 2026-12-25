import type { AsHookCaller, Prototype } from '@proto.ui/core';
import popoverRootProto, { asPopoverRoot as asPopoverRootProto } from './root.proto';
import popoverContentProto, { asPopoverContent as asPopoverContentProto } from './content.proto';
import popoverTitleProto, { asPopoverTitle as asPopoverTitleProto } from './title.proto';
import popoverDescriptionProto, {
  asPopoverDescription as asPopoverDescriptionProto,
} from './description.proto';
import popoverTriggerProto, { asPopoverTrigger as asPopoverTriggerProto } from './trigger.proto';
import popoverCloseProto, { asPopoverClose as asPopoverCloseProto } from './close.proto';
import type {
  PopoverCloseAsHookContract,
  PopoverCloseExposes,
  PopoverCloseProps,
  PopoverContentAsHookContract,
  PopoverContentExposes,
  PopoverContentProps,
  PopoverDescriptionAsHookContract,
  PopoverDescriptionExposes,
  PopoverDescriptionProps,
  PopoverRootAsHookContract,
  PopoverRootExposes,
  PopoverRootProps,
  PopoverTitleAsHookContract,
  PopoverTitleExposes,
  PopoverTitleProps,
  PopoverTriggerAsHookContract,
  PopoverTriggerExposes,
  PopoverTriggerProps,
} from './types';

export type {
  PopoverCloseAsHookContract,
  PopoverCloseExposes,
  PopoverCloseProps,
  PopoverContentAsHookContract,
  PopoverContentExposes,
  PopoverContentProps,
  PopoverDescriptionAsHookContract,
  PopoverDescriptionExposes,
  PopoverDescriptionProps,
  PopoverRootAsHookContract,
  PopoverRootExposes,
  PopoverRootProps,
  PopoverTitleAsHookContract,
  PopoverTitleExposes,
  PopoverTitleProps,
  PopoverTriggerAsHookContract,
  PopoverTriggerExposes,
  PopoverTriggerProps,
} from './types';
export type { PopoverContextValue } from './authoring';

export { POPOVER_CONTEXT, POPOVER_FAMILY } from './authoring';
export const asPopoverRoot: AsHookCaller<
  PopoverRootProps,
  PopoverRootExposes,
  PopoverRootAsHookContract
> = asPopoverRootProto as unknown as AsHookCaller<
  PopoverRootProps,
  PopoverRootExposes,
  PopoverRootAsHookContract
>;
export const popoverRoot: Prototype<PopoverRootProps, PopoverRootExposes> =
  popoverRootProto as Prototype<PopoverRootProps, PopoverRootExposes>;
export const asPopoverTrigger: AsHookCaller<
  PopoverTriggerProps,
  PopoverTriggerExposes,
  PopoverTriggerAsHookContract
> = asPopoverTriggerProto as unknown as AsHookCaller<
  PopoverTriggerProps,
  PopoverTriggerExposes,
  PopoverTriggerAsHookContract
>;
export const popoverTrigger: Prototype<PopoverTriggerProps, PopoverTriggerExposes> =
  popoverTriggerProto as Prototype<PopoverTriggerProps, PopoverTriggerExposes>;
export const asPopoverContent: AsHookCaller<
  PopoverContentProps,
  PopoverContentExposes,
  PopoverContentAsHookContract
> = asPopoverContentProto as unknown as AsHookCaller<
  PopoverContentProps,
  PopoverContentExposes,
  PopoverContentAsHookContract
>;
export const popoverContent: Prototype<PopoverContentProps, PopoverContentExposes> =
  popoverContentProto as Prototype<PopoverContentProps, PopoverContentExposes>;
export const asPopoverTitle: AsHookCaller<
  PopoverTitleProps,
  PopoverTitleExposes,
  PopoverTitleAsHookContract
> = asPopoverTitleProto as unknown as AsHookCaller<
  PopoverTitleProps,
  PopoverTitleExposes,
  PopoverTitleAsHookContract
>;
export const popoverTitle: Prototype<PopoverTitleProps, PopoverTitleExposes> =
  popoverTitleProto as Prototype<PopoverTitleProps, PopoverTitleExposes>;
export const asPopoverDescription: AsHookCaller<
  PopoverDescriptionProps,
  PopoverDescriptionExposes,
  PopoverDescriptionAsHookContract
> = asPopoverDescriptionProto as unknown as AsHookCaller<
  PopoverDescriptionProps,
  PopoverDescriptionExposes,
  PopoverDescriptionAsHookContract
>;
export const popoverDescription: Prototype<PopoverDescriptionProps, PopoverDescriptionExposes> =
  popoverDescriptionProto as Prototype<PopoverDescriptionProps, PopoverDescriptionExposes>;
export const asPopoverClose: AsHookCaller<
  PopoverCloseProps,
  PopoverCloseExposes,
  PopoverCloseAsHookContract
> = asPopoverCloseProto as unknown as AsHookCaller<
  PopoverCloseProps,
  PopoverCloseExposes,
  PopoverCloseAsHookContract
>;
export const popoverClose: Prototype<PopoverCloseProps, PopoverCloseExposes> =
  popoverCloseProto as Prototype<PopoverCloseProps, PopoverCloseExposes>;

export default popoverRoot;
