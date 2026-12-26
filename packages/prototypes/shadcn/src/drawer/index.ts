import type { Prototype } from '@proto.ui/core';
import type {
  DrawerDescriptionProps,
  DrawerFooterProps,
  DrawerHeaderProps,
  DrawerTitleProps,
} from './types';
import type {
  DrawerHeaderExposes,
  DrawerDescriptionExposes,
  DrawerFooterExposes,
  DrawerTitleExposes,
} from '@proto.ui/prototypes-base/drawer';
import drawerHeaderProto from './header.proto';
import drawerTitleProto from './title.proto';
import drawerDescriptionProto from './description.proto';
import drawerFooterProto from './footer.proto';

export { default as drawerRoot } from './root.proto';
export { default as drawerTrigger } from './trigger.proto';
export { default as drawerContent } from './content.proto';
export const drawerTitle: Prototype<DrawerTitleProps, DrawerTitleExposes> =
  drawerTitleProto as Prototype<DrawerTitleProps, DrawerTitleExposes>;
export const drawerDescription: Prototype<DrawerDescriptionProps, DrawerDescriptionExposes> =
  drawerDescriptionProto as Prototype<DrawerDescriptionProps, DrawerDescriptionExposes>;
export { default as drawerClose } from './close.proto';
export { default as drawerMask } from './mask.proto';
export { default as drawerHandle } from './handle.proto';
export { default } from './root.proto';
export type {
  DrawerHandleExposes,
  DrawerRootExposes,
  DrawerTriggerExposes,
  DrawerContentExposes,
  DrawerTitleExposes,
  DrawerDescriptionExposes,
  DrawerCloseExposes,
  DrawerMaskExposes,
} from '@proto.ui/prototypes-base/drawer';

export const drawerFooter: Prototype<DrawerFooterProps, DrawerFooterExposes> =
  drawerFooterProto as Prototype<DrawerFooterProps, DrawerFooterExposes>;
export type { DrawerFooterExposes } from '@proto.ui/prototypes-base/drawer';

export const drawerHeader = drawerHeaderProto as Prototype<DrawerHeaderProps, DrawerHeaderExposes>;
export type { DrawerHeaderExposes } from '@proto.ui/prototypes-base/drawer';

export type {
  DrawerTriggerProps,
  DrawerCloseProps,
  DrawerRootProps,
  DrawerContentProps,
  DrawerMaskProps,
  DrawerHandleProps,
  DrawerHeaderProps,
  DrawerFooterProps,
  DrawerTitleProps,
  DrawerDescriptionProps,
} from './types';
