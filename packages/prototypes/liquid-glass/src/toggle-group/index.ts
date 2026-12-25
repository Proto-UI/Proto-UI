import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import toggleGroupIndicatorProto from './indicator.proto';
import type {
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupRootExposes,
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupItemExposes,
  LiquidGlassToggleGroupIndicatorProps,
  LiquidGlassToggleGroupIndicatorExposes,
} from './types';

const toggleGroupRoot: Prototype<
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupRootExposes
> = toggleGroupRootProto as unknown as Prototype<
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupRootExposes
>;
const toggleGroupItem: Prototype<
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupItemExposes
> = toggleGroupItemProto as unknown as Prototype<
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupItemExposes
>;
const toggleGroupIndicator: Prototype<
  LiquidGlassToggleGroupIndicatorProps,
  LiquidGlassToggleGroupIndicatorExposes
> = toggleGroupIndicatorProto as unknown as Prototype<
  LiquidGlassToggleGroupIndicatorProps,
  LiquidGlassToggleGroupIndicatorExposes
>;

export { toggleGroupRoot, toggleGroupRoot as liquidGlassToggleGroupRoot };
export { toggleGroupItem, toggleGroupItem as liquidGlassToggleGroupItem };
export { toggleGroupIndicator, toggleGroupIndicator as liquidGlassToggleGroupIndicator };
export default toggleGroupRoot;
export type * from './types';
export type {
  LiquidGlassToggleGroupRootProps as ToggleGroupRootProps,
  LiquidGlassToggleGroupItemProps as ToggleGroupItemProps,
} from './types';
export type {
  ToggleGroupRootExposes,
  ToggleGroupItemExposes,
} from '@proto.ui/prototypes-base/toggle-group';
