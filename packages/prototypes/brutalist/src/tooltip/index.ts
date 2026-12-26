import type { Prototype } from '@proto.ui/core';
import { BrutalistTooltipTrigger as tooltipTriggerProto } from './trigger.proto';
import tooltipContentProto from './content.proto';
import type {
  BrutalistTooltipTriggerExposes,
  BrutalistTooltipTriggerProps,
  BrutalistTooltipContentExposes,
  BrutalistTooltipContentProps,
} from './types';

export { BrutalistTooltipGroup } from './group.proto';
export { BrutalistTooltipRoot } from './root.proto';
export const BrutalistTooltipTrigger = tooltipTriggerProto as Prototype<
  BrutalistTooltipTriggerProps,
  BrutalistTooltipTriggerExposes
>;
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
