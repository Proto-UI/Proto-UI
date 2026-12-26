import type { AsHookCaller, Prototype } from '@proto.ui/core';
import tooltipGroupProto, { asTooltipGroup as asTooltipGroup04 } from './group.proto';
import tooltipRootProto, { asTooltipRoot as asTooltipRoot04 } from './root.proto';
import tooltipTriggerProto, { asTooltipTrigger as asTooltipTrigger04 } from './trigger.proto';
import tooltipContentProto, { asTooltipContent as asTooltipContentProto } from './content.proto';
import type {
  TooltipGroupProps,
  TooltipGroupExposes,
  TooltipGroupAsHookContract,
  TooltipRootProps,
  TooltipRootExposes,
  TooltipRootAsHookContract,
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
export { useTooltipTrigger } from './shared';
export const asTooltipGroup = asTooltipGroup04 as unknown as AsHookCaller<
  TooltipGroupProps,
  TooltipGroupExposes,
  TooltipGroupAsHookContract
>;
export const tooltipGroup = tooltipGroupProto as Prototype<TooltipGroupProps, TooltipGroupExposes>;
export const asTooltipRoot = asTooltipRoot04 as unknown as AsHookCaller<
  TooltipRootProps,
  TooltipRootExposes,
  TooltipRootAsHookContract
>;
export const tooltipRoot = tooltipRootProto as Prototype<TooltipRootProps, TooltipRootExposes>;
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

export default tooltipRoot;
