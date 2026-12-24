import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import type {
  DuostrapToggleGroupRootProps,
  DuostrapToggleGroupRootExposes,
  DuostrapToggleGroupItemProps,
  DuostrapToggleGroupItemExposes,
} from './types';

const toggleGroupRoot: Prototype<DuostrapToggleGroupRootProps, DuostrapToggleGroupRootExposes> =
  toggleGroupRootProto as unknown as Prototype<
    DuostrapToggleGroupRootProps,
    DuostrapToggleGroupRootExposes
  >;
const toggleGroupItem: Prototype<DuostrapToggleGroupItemProps, DuostrapToggleGroupItemExposes> =
  toggleGroupItemProto as unknown as Prototype<
    DuostrapToggleGroupItemProps,
    DuostrapToggleGroupItemExposes
  >;

export { toggleGroupRoot, toggleGroupItem };
export default toggleGroupRoot;
export type * from './types';
export type {
  DuostrapToggleGroupRootProps as ToggleGroupRootProps,
  DuostrapToggleGroupItemProps as ToggleGroupItemProps,
} from './types';
export type {
  ToggleGroupRootExposes,
  ToggleGroupItemExposes,
} from '@proto.ui/prototypes-base/toggle-group';
