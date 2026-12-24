import type { Prototype } from '@proto.ui/core';
import toggleGroupRootProto from './root.proto';
import toggleGroupItemProto from './item.proto';
import type {
  ShadcnToggleGroupRootProps,
  ShadcnToggleGroupRootExposes,
  ShadcnToggleGroupItemProps,
  ShadcnToggleGroupItemExposes,
} from './types';

const toggleGroupRoot: Prototype<ShadcnToggleGroupRootProps, ShadcnToggleGroupRootExposes> =
  toggleGroupRootProto as unknown as Prototype<
    ShadcnToggleGroupRootProps,
    ShadcnToggleGroupRootExposes
  >;
const toggleGroupItem: Prototype<ShadcnToggleGroupItemProps, ShadcnToggleGroupItemExposes> =
  toggleGroupItemProto as unknown as Prototype<
    ShadcnToggleGroupItemProps,
    ShadcnToggleGroupItemExposes
  >;

export { toggleGroupRoot, toggleGroupRoot as shadcnToggleGroupRoot };
export { toggleGroupItem, toggleGroupItem as shadcnToggleGroupItem };
export default toggleGroupRoot;
export type * from './types';
export type {
  ShadcnToggleGroupRootProps as ToggleGroupRootProps,
  ShadcnToggleGroupItemProps as ToggleGroupItemProps,
} from './types';
export type {
  ToggleGroupRootExposes,
  ToggleGroupItemExposes,
} from '@proto.ui/prototypes-base/toggle-group';
