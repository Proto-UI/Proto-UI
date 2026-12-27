import type { Prototype } from '@proto.ui/core';
import type {
  TooltipGroupExposes,
  TooltipGroupProps,
  TooltipRootExposes,
  TooltipRootProps,
  TooltipTriggerExposes,
  TooltipTriggerProps,
  TooltipContentExposes,
  TooltipContentProps,
} from '@proto.ui/prototypes-base/tooltip';
import tooltipGroupProto from './group.proto';
import tooltipRootProto from './root.proto';
import tooltipTriggerProto from './trigger.proto';
import tooltipContentProto from './content.proto';

export const tooltipGroup: Prototype<TooltipGroupProps, TooltipGroupExposes> =
  tooltipGroupProto as Prototype<TooltipGroupProps, TooltipGroupExposes>;
export const tooltipRoot: Prototype<TooltipRootProps, TooltipRootExposes> =
  tooltipRootProto as Prototype<TooltipRootProps, TooltipRootExposes>;
export const tooltipTrigger = tooltipTriggerProto as Prototype<
  TooltipTriggerProps,
  TooltipTriggerExposes
>;
export const tooltipContent: Prototype<TooltipContentProps, TooltipContentExposes> =
  tooltipContentProto as Prototype<TooltipContentProps, TooltipContentExposes>;
export default tooltipRoot;
export type {
  TooltipGroupProps,
  TooltipGroupExposes,
  TooltipRootProps,
  TooltipRootExposes,
  TooltipTriggerProps,
  TooltipTriggerExposes,
  TooltipContentProps,
  TooltipContentExposes,
} from '@proto.ui/prototypes-base/tooltip';
