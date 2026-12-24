import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import type {
  LiquidGlassRadioGroupIndicatorExposes,
  LiquidGlassRadioGroupIndicatorProps,
} from './types';

export { default as radioGroupRoot, default as liquidGlassRadioGroupRoot } from './root.proto';
export { default as radioGroupItem, default as liquidGlassRadioGroupItem } from './item.proto';
export const radioGroupIndicator: Prototype<
  LiquidGlassRadioGroupIndicatorProps,
  LiquidGlassRadioGroupIndicatorExposes
> = radioGroupIndicatorProto as Prototype<
  LiquidGlassRadioGroupIndicatorProps,
  LiquidGlassRadioGroupIndicatorExposes
>;
export { radioGroupIndicator as liquidGlassRadioGroupIndicator };
export type {
  LiquidGlassRadioGroupRootProps,
  LiquidGlassRadioGroupRootExposes,
  LiquidGlassRadioGroupRootStateHandles,
  LiquidGlassRadioGroupRootAsHookContract,
  LiquidGlassRadioGroupItemProps,
  LiquidGlassRadioGroupItemExposes,
  LiquidGlassRadioGroupItemStateHandles,
  LiquidGlassRadioGroupItemAsHookContract,
  LiquidGlassRadioGroupIndicatorProps,
  LiquidGlassRadioGroupIndicatorExposes,
  LiquidGlassRadioGroupIndicatorStateHandles,
  LiquidGlassRadioGroupIndicatorAsHookContract,
} from './types';
