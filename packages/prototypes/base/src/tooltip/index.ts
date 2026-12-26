import type { AsHookCaller, Prototype } from '@proto.ui/core';
import tooltipRootProto from './root.proto';
import tooltipContentProto, { asTooltipContent as asTooltipContentProto } from './content.proto';
import type {
  TooltipContentAsHookContract,
  TooltipContentExposes,
  TooltipContentProps,
} from './types';

export type {
  TooltipAlign,
  TooltipContentAsHookContract,
  TooltipContentExposes,
  TooltipContentProps,
  TooltipGroupAsHookContract,
  TooltipGroupExposes,
  TooltipGroupProps,
  TooltipRootAsHookContract,
  TooltipRootExposes,
  TooltipRootProps,
  TooltipRootStateHandles,
  TooltipSide,
  TooltipTriggerAsHookContract,
  TooltipTriggerExposes,
  TooltipTriggerProps,
  TooltipTriggerStateHandles,
} from './types';
export type {
  TooltipContextValue,
  TooltipGroupContextValue,
  TooltipInteractionReason,
} from './shared';

export { TOOLTIP_CONTEXT, TOOLTIP_FAMILY, TOOLTIP_GROUP_CONTEXT } from './shared';
export { asTooltipGroup, default as tooltipGroup } from './group.proto';
export { asTooltipRoot, default as tooltipRoot } from './root.proto';
export { asTooltipTrigger, useTooltipTrigger, default as tooltipTrigger } from './trigger.proto';
export const asTooltipContent: AsHookCaller<
  TooltipContentProps,
  TooltipContentExposes,
  TooltipContentAsHookContract
> = asTooltipContentProto as unknown as AsHookCaller<
  TooltipContentProps,
  TooltipContentExposes,
  TooltipContentAsHookContract
>;
export const tooltipContent: Prototype<TooltipContentProps, TooltipContentExposes> =
  tooltipContentProto as Prototype<TooltipContentProps, TooltipContentExposes>;

export default tooltipRootProto;
