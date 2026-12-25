import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import type {
  BrutalistToggleGroupRootProps,
  BrutalistToggleGroupRootExposes,
  BrutalistToggleGroupItemProps,
  BrutalistToggleGroupItemExposes,
} from './types';

const toggleGroupRoot: Prototype<BrutalistToggleGroupRootProps, BrutalistToggleGroupRootExposes> =
  toggleGroupRootProto as unknown as Prototype<
    BrutalistToggleGroupRootProps,
    BrutalistToggleGroupRootExposes
  >;
const toggleGroupItem: Prototype<BrutalistToggleGroupItemProps, BrutalistToggleGroupItemExposes> =
  toggleGroupItemProto as unknown as Prototype<
    BrutalistToggleGroupItemProps,
    BrutalistToggleGroupItemExposes
  >;

export { toggleGroupRoot, toggleGroupRoot as brutalistToggleGroupRoot };
export { toggleGroupItem, toggleGroupItem as brutalistToggleGroupItem };
export default toggleGroupRoot;
export type * from './types';
export type {
  BrutalistToggleGroupRootProps as ToggleGroupRootProps,
  BrutalistToggleGroupItemProps as ToggleGroupItemProps,
} from './types';
export type {
  ToggleGroupRootExposes,
  ToggleGroupItemExposes,
} from '@proto.ui/prototypes-base/toggle-group';
