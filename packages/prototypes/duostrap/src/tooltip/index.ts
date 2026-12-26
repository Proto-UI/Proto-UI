import type { Prototype } from '@proto.ui/core';
import type {
  TooltipTriggerExposes,
  TooltipTriggerProps,
  TooltipContentExposes,
  TooltipContentProps,
} from '@proto.ui/prototypes-base/tooltip';
import tooltipTriggerProto from './trigger.proto';
import tooltipContentProto from './content.proto';

export { default as tooltipGroup } from './group.proto';
export { default as tooltipRoot } from './root.proto';
export const tooltipTrigger = tooltipTriggerProto as Prototype<
  TooltipTriggerProps,
  TooltipTriggerExposes
>;
export const tooltipContent: Prototype<TooltipContentProps, TooltipContentExposes> =
  tooltipContentProto as Prototype<TooltipContentProps, TooltipContentExposes>;
export { default } from './root.proto';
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
