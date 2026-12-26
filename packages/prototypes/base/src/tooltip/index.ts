import type { AsHookCaller, Prototype } from '@proto.ui/core';
import tooltipTriggerProto, { asTooltipTrigger as asTooltipTrigger04 } from './trigger.proto';
import tooltipRootProto from './root.proto';
import tooltipContentProto, { asTooltipContent as asTooltipContentProto } from './content.proto';
import type {
  TooltipTriggerProps,
  TooltipTriggerExposes,
  TooltipTriggerAsHookContract,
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
export { useTooltipTrigger } from './shared';
export const asTooltipTrigger = asTooltipTrigger04 as unknown as AsHookCaller<
  TooltipTriggerProps,
  TooltipTriggerExposes,
  TooltipTriggerAsHookContract
>;
export const tooltipTrigger = tooltipTriggerProto as Prototype<
  TooltipTriggerProps,
  TooltipTriggerExposes
>;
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
