import type { AsHookCaller, Prototype } from '@proto.ui/core';
import popoverRoot from './root.proto';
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
  PopoverDescriptionAsHookContract,
  PopoverDescriptionExposes,
  PopoverDescriptionProps,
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
  PopoverContentHandles,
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
export type { PopoverContextValue } from './shared';

export { POPOVER_CONTEXT, POPOVER_FAMILY } from './shared';
export { asPopoverRoot, default as popoverRoot } from './root.proto';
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
export { asPopoverContent, default as popoverContent } from './content.proto';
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
