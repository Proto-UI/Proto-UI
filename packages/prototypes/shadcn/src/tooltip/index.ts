import type { Prototype } from '@proto.ui/core';
import type { ShadcnTooltipContentExposes, ShadcnTooltipContentProps } from './types';
import tooltipContentProto from './content.proto';

export { default as ShadcnTooltipGroup, default as shadcnTooltipGroup } from './group.proto';
export { default as ShadcnTooltipRoot, default as shadcnTooltipRoot } from './root.proto';
export { default as ShadcnTooltipTrigger, default as shadcnTooltipTrigger } from './trigger.proto';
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
