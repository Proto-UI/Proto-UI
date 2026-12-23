import type { Prototype } from '@proto.ui/core';
import collapsibleContentProto from './content.proto';
import collapsibleRootProto from './root.proto';
import collapsibleTriggerProto from './trigger.proto';
import type {
  LiquidGlassCollapsibleContentExposes,
  LiquidGlassCollapsibleContentProps,
  LiquidGlassCollapsibleRootExposes,
  LiquidGlassCollapsibleRootProps,
  LiquidGlassCollapsibleTriggerExposes,
  LiquidGlassCollapsibleTriggerProps,
} from './types';

const collapsibleRoot: Prototype<
  LiquidGlassCollapsibleRootProps,
  LiquidGlassCollapsibleRootExposes
> = collapsibleRootProto as Prototype<
  LiquidGlassCollapsibleRootProps,
  LiquidGlassCollapsibleRootExposes
>;
const collapsibleTrigger: Prototype<
  LiquidGlassCollapsibleTriggerProps,
  LiquidGlassCollapsibleTriggerExposes
> = collapsibleTriggerProto as Prototype<
  LiquidGlassCollapsibleTriggerProps,
  LiquidGlassCollapsibleTriggerExposes
>;
const collapsibleContent: Prototype<
  LiquidGlassCollapsibleContentProps,
  LiquidGlassCollapsibleContentExposes
> = collapsibleContentProto as Prototype<
  LiquidGlassCollapsibleContentProps,
  LiquidGlassCollapsibleContentExposes
>;

export type {
  LiquidGlassCollapsibleRootProps,
  LiquidGlassCollapsibleRootExposes,
  LiquidGlassCollapsibleRootAsHookContract,
  LiquidGlassCollapsibleTriggerProps,
  LiquidGlassCollapsibleTriggerExposes,
  LiquidGlassCollapsibleTriggerAsHookContract,
  LiquidGlassCollapsibleContentProps,
  LiquidGlassCollapsibleContentExposes,
  LiquidGlassCollapsibleContentAsHookContract,
} from './types';
export {
  collapsibleRoot,
  collapsibleRoot as liquidGlassCollapsibleRoot,
  collapsibleTrigger,
  collapsibleTrigger as liquidGlassCollapsibleTrigger,
  collapsibleContent,
  collapsibleContent as liquidGlassCollapsibleContent,
};
