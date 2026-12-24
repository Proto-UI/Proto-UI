import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import type {
  ToggleGroupRootProps,
  ToggleGroupRootExposes,
  ToggleGroupItemProps,
  ToggleGroupItemExposes,
} from './types';

export const toggleGroupRoot: Prototype<ToggleGroupRootProps, ToggleGroupRootExposes> =
  toggleGroupRootProto as unknown as Prototype<ToggleGroupRootProps, ToggleGroupRootExposes>;
export const toggleGroupItem: Prototype<ToggleGroupItemProps, ToggleGroupItemExposes> =
  toggleGroupItemProto as unknown as Prototype<ToggleGroupItemProps, ToggleGroupItemExposes>;

export { toggleGroupRoot as default };
export { asToggleGroupRoot } from './root.proto';
export { asToggleGroupItem } from './item.proto';
export { TOGGLE_GROUP_FAMILY } from './shared';
export type * from './types';
