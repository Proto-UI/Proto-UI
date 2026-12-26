import type { Prototype } from '@proto.ui/core';
import type {
  DrawerCloseExposes,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerTitleExposes,
  DrawerTitleProps,
  DrawerTriggerExposes,
} from '@proto.ui/prototypes-base/drawer';
import type { DrawerCloseProps, DrawerTriggerProps } from './types';
import drawerTriggerProto from './trigger.proto';
import drawerCloseProto from './close.proto';
import drawerHeaderProto from './header.proto';
import drawerTitleProto from './title.proto';
import drawerDescriptionProto from './description.proto';
import drawerFooterProto from './footer.proto';

export { default as drawerRoot } from './root.proto';
export const drawerTrigger: Prototype<DrawerTriggerProps, DrawerTriggerExposes> =
  drawerTriggerProto as Prototype<DrawerTriggerProps, DrawerTriggerExposes>;
export { default as drawerContent } from './content.proto';
export const drawerTitle: Prototype<DrawerTitleProps, DrawerTitleExposes> =
  drawerTitleProto as Prototype<DrawerTitleProps, DrawerTitleExposes>;
export const drawerDescription: Prototype<DrawerDescriptionProps, DrawerDescriptionExposes> =
  drawerDescriptionProto as Prototype<DrawerDescriptionProps, DrawerDescriptionExposes>;
export const drawerClose: Prototype<DrawerCloseProps, DrawerCloseExposes> =
  drawerCloseProto as Prototype<DrawerCloseProps, DrawerCloseExposes>;
export { default as drawerMask } from './mask.proto';
export { default as drawerHandle } from './handle.proto';
export const drawerHeader = drawerHeaderProto as Prototype<DrawerHeaderProps, DrawerHeaderExposes>;
export const drawerFooter: Prototype<DrawerFooterProps, DrawerFooterExposes> =
  drawerFooterProto as Prototype<DrawerFooterProps, DrawerFooterExposes>;
export { default } from './root.proto';
export type {
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerRootProps,
  DrawerRootExposes,
  DrawerTriggerExposes,
  DrawerContentExposes,
  DrawerTitleProps,
  DrawerTitleExposes,
  DrawerDescriptionProps,
  DrawerDescriptionExposes,
  DrawerCloseExposes,
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerHeaderProps,
  DrawerHeaderExposes,
  DrawerFooterProps,
  DrawerFooterExposes,
} from '@proto.ui/prototypes-base/drawer';
export type {
  DrawerContentProps,
  DrawerTriggerProps,
  DrawerCloseProps,
  LiquidGlassDrawerMaterial,
  LiquidGlassDrawerCommandVariant,
} from './types';
