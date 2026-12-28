import type { Prototype } from '@proto.ui/core';
import type {
  ShadcnTooltipGroupExposes,
  ShadcnTooltipGroupProps,
  ShadcnTooltipRootExposes,
  ShadcnTooltipRootProps,
  ShadcnTooltipTriggerExposes,
  ShadcnTooltipTriggerProps,
  ShadcnTooltipContentExposes,
  ShadcnTooltipContentProps,
} from './types';
import tooltipGroupProto from './group.proto';
import tooltipRootProto from './root.proto';
import tooltipTriggerProto from './trigger.proto';
import tooltipContentProto from './content.proto';

export const ShadcnTooltipGroup: Prototype<ShadcnTooltipGroupProps, ShadcnTooltipGroupExposes> =
  tooltipGroupProto as Prototype<ShadcnTooltipGroupProps, ShadcnTooltipGroupExposes>;
export const shadcnTooltipGroup = ShadcnTooltipGroup;
export const ShadcnTooltipRoot: Prototype<ShadcnTooltipRootProps, ShadcnTooltipRootExposes> =
  tooltipRootProto as Prototype<ShadcnTooltipRootProps, ShadcnTooltipRootExposes>;
export const shadcnTooltipRoot = ShadcnTooltipRoot;
export const ShadcnTooltipTrigger: Prototype<
  ShadcnTooltipTriggerProps,
  ShadcnTooltipTriggerExposes
> = tooltipTriggerProto as Prototype<ShadcnTooltipTriggerProps, ShadcnTooltipTriggerExposes>;
export const shadcnTooltipTrigger = ShadcnTooltipTrigger;
export const ShadcnTooltipContent: Prototype<
  ShadcnTooltipContentProps,
  ShadcnTooltipContentExposes
> = tooltipContentProto as Prototype<ShadcnTooltipContentProps, ShadcnTooltipContentExposes>;
export const shadcnTooltipContent = ShadcnTooltipContent;
export type {
  ShadcnTooltipGroupProps,
  ShadcnTooltipGroupExposes,
  ShadcnTooltipGroupAsHookContract,
  ShadcnTooltipRootProps,
  ShadcnTooltipRootExposes,
  ShadcnTooltipRootStateHandles,
  ShadcnTooltipRootAsHookContract,
  ShadcnTooltipTriggerProps,
  ShadcnTooltipTriggerExposes,
  ShadcnTooltipTriggerStateHandles,
  ShadcnTooltipTriggerAsHookContract,
  ShadcnTooltipContentProps,
  ShadcnTooltipContentExposes,
  ShadcnTooltipContentAsHookContract,
} from './types';
