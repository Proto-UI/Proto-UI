import type { Prototype } from '@proto.ui/core';
import tooltipContentProto from './content.proto';
import type { BrutalistTooltipContentExposes, BrutalistTooltipContentProps } from './types';

export { BrutalistTooltipGroup } from './group.proto';
export { BrutalistTooltipRoot } from './root.proto';
export { BrutalistTooltipTrigger } from './trigger.proto';
export const BrutalistTooltipContent: Prototype<
  BrutalistTooltipContentProps,
  BrutalistTooltipContentExposes
> = tooltipContentProto as Prototype<BrutalistTooltipContentProps, BrutalistTooltipContentExposes>;
export type {
  BrutalistTooltipGroupProps,
  BrutalistTooltipGroupExposes,
  BrutalistTooltipRootProps,
  BrutalistTooltipRootExposes,
  BrutalistTooltipTriggerProps,
  BrutalistTooltipTriggerExposes,
  BrutalistTooltipContentProps,
  BrutalistTooltipContentExposes,
} from './types';
