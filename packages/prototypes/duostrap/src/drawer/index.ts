import type { Prototype } from '@proto.ui/core';
import type {
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerTitleExposes,
  DrawerTitleProps,
} from '@proto.ui/prototypes-base/drawer';
import drawerTitleProto from './title.proto';
import drawerDescriptionProto from './description.proto';
import drawerFooterProto from './footer.proto';
import drawerHeaderProto from './header.proto';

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
export const drawerHeader: Prototype<DrawerHeaderProps, DrawerHeaderExposes> =
  drawerHeaderProto as Prototype<DrawerHeaderProps, DrawerHeaderExposes>;
export const drawerFooter: Prototype<DrawerFooterProps, DrawerFooterExposes> =
  drawerFooterProto as Prototype<DrawerFooterProps, DrawerFooterExposes>;
export { default } from './root.proto';
export type {
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerRootProps,
  DrawerRootExposes,
  DrawerTriggerProps,
  DrawerTriggerExposes,
  DrawerContentProps,
  DrawerContentExposes,
  DrawerTitleProps,
  DrawerTitleExposes,
  DrawerDescriptionProps,
  DrawerDescriptionExposes,
  DrawerCloseProps,
  DrawerCloseExposes,
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerHeaderProps,
  DrawerHeaderExposes,
  DrawerFooterProps,
  DrawerFooterExposes,
} from '@proto.ui/prototypes-base/drawer';
