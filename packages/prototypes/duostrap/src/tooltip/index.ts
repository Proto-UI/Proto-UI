import type { Prototype } from '@proto.ui/core';
import type { TooltipContentExposes, TooltipContentProps } from '@proto.ui/prototypes-base/tooltip';
import tooltipContentProto from './content.proto';

export { default as tooltipGroup } from './group.proto';
export { default as tooltipRoot } from './root.proto';
export { default as tooltipTrigger } from './trigger.proto';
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
