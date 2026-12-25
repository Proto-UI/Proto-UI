import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import type {
  LiquidGlassToggleGroupRootProps,
  LiquidGlassToggleGroupRootExposes,
  LiquidGlassToggleGroupItemProps,
  LiquidGlassToggleGroupItemExposes,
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

export { toggleGroupRoot, toggleGroupRoot as liquidGlassToggleGroupRoot };
export { toggleGroupItem, toggleGroupItem as liquidGlassToggleGroupItem };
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
