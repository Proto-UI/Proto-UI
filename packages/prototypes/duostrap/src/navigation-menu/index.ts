import type { Prototype } from '@proto.ui/core';
import type {
  NavigationMenuRootProps,
  NavigationMenuRootExposes,
  NavigationMenuTriggerProps,
  NavigationMenuTriggerExposes,
  NavigationMenuContentProps,
  NavigationMenuContentExposes,
  NavigationMenuItemProps,
  NavigationMenuItemExposes,
  NavigationMenuLinkProps,
  NavigationMenuLinkExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import navigationMenuRootProto from './root.proto';
import navigationMenuTriggerProto from './trigger.proto';
import navigationMenuContentProto from './content.proto';
import navigationMenuItemProto from './item.proto';
import navigationMenuLinkProto from './link.proto';

export const navigationMenuRoot = navigationMenuRootProto as Prototype<
  NavigationMenuRootProps,
  NavigationMenuRootExposes
>;
export const navigationMenuTrigger = navigationMenuTriggerProto as unknown as Prototype<
  NavigationMenuTriggerProps,
  NavigationMenuTriggerExposes
>;
export const navigationMenuContent = navigationMenuContentProto as unknown as Prototype<
  NavigationMenuContentProps,
  NavigationMenuContentExposes
>;
export const navigationMenuItem = navigationMenuItemProto as Prototype<
  NavigationMenuItemProps,
  NavigationMenuItemExposes
>;
export const navigationMenuLink = navigationMenuLinkProto as unknown as Prototype<
  NavigationMenuLinkProps,
  NavigationMenuLinkExposes
>;
export default navigationMenuRoot;
export type {
  NavigationMenuRootProps,
  NavigationMenuRootExposes,
  NavigationMenuTriggerProps,
  NavigationMenuTriggerExposes,
  NavigationMenuContentProps,
  NavigationMenuContentExposes,
  NavigationMenuItemProps,
  NavigationMenuItemExposes,
  NavigationMenuLinkProps,
  NavigationMenuLinkExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
