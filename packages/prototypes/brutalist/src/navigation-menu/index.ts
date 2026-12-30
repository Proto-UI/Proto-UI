import type { Prototype } from '@proto.ui/core';
import navigationMenuRootProto from './root.proto';
import navigationMenuContentProto from './content.proto';
import type {
  NavigationMenuRootProps,
  NavigationMenuRootExposes,
  NavigationMenuContentProps,
  NavigationMenuContentExposes,
} from '@proto.ui/prototypes-base/navigation-menu';

export const navigationMenuRoot = navigationMenuRootProto as Prototype<
  NavigationMenuRootProps,
  NavigationMenuRootExposes
>;
export { default as navigationMenuTrigger } from './trigger.proto';
export const navigationMenuContent = navigationMenuContentProto as unknown as Prototype<
  NavigationMenuContentProps,
  NavigationMenuContentExposes
>;
export { default as navigationMenuItem } from './item.proto';
export { default as navigationMenuLink } from './link.proto';
export { default } from './root.proto';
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
