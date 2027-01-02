import type { Prototype } from '@proto.ui/core';
import radioGroupItemProto from './item.proto';
import radioGroupIndicatorProto from './indicator.proto';
import type {
  LiquidGlassRadioGroupItemProps,
  LiquidGlassRadioGroupItemExposes,
  LiquidGlassRadioGroupIndicatorExposes,
  LiquidGlassRadioGroupIndicatorProps,
} from './types';

export { default as radioGroupRoot, default as liquidGlassRadioGroupRoot } from './root.proto';
export const radioGroupItem = radioGroupItemProto as unknown as Prototype<
  LiquidGlassRadioGroupItemProps,
  LiquidGlassRadioGroupItemExposes
>;
export { radioGroupItem as liquidGlassRadioGroupItem };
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
