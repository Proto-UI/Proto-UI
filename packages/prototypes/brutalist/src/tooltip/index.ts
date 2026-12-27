import type { Prototype } from '@proto.ui/core';
import { BrutalistTooltipGroup as tooltipGroupProto } from './group.proto';
import { BrutalistTooltipRoot as tooltipRootProto } from './root.proto';
import { BrutalistTooltipTrigger as tooltipTriggerProto } from './trigger.proto';
import tooltipContentProto from './content.proto';
import type {
  BrutalistTooltipGroupExposes,
  BrutalistTooltipGroupProps,
  BrutalistTooltipRootExposes,
  BrutalistTooltipRootProps,
  BrutalistTooltipTriggerExposes,
  BrutalistTooltipTriggerProps,
  BrutalistTooltipContentExposes,
  BrutalistTooltipContentProps,
} from './types';

export const BrutalistTooltipGroup: Prototype<
  BrutalistTooltipGroupProps,
  BrutalistTooltipGroupExposes
> = tooltipGroupProto as Prototype<BrutalistTooltipGroupProps, BrutalistTooltipGroupExposes>;
export const BrutalistTooltipRoot: Prototype<
  BrutalistTooltipRootProps,
  BrutalistTooltipRootExposes
> = tooltipRootProto as Prototype<BrutalistTooltipRootProps, BrutalistTooltipRootExposes>;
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
