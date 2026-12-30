import type { Prototype } from '@proto.ui/core';
import type {
  DrawerRootProps,
  DrawerRootExposes,
  DrawerContentProps,
  DrawerContentExposes,
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerCloseExposes,
  DrawerCloseProps,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerTitleExposes,
  DrawerTitleProps,
  DrawerTriggerExposes,
  DrawerTriggerProps,
} from '@proto.ui/prototypes-base/drawer';
import drawerTriggerProto from './trigger.proto';
import drawerCloseProto from './close.proto';
import drawerTitleProto from './title.proto';
import drawerDescriptionProto from './description.proto';
import drawerFooterProto from './footer.proto';
import drawerHeaderProto from './header.proto';
import drawerRootProto from './root.proto';
import drawerContentProto from './content.proto';
import drawerMaskProto from './mask.proto';
import drawerHandleProto from './handle.proto';

export const drawerRoot = drawerRootProto as Prototype<DrawerRootProps, DrawerRootExposes>;
export const drawerTrigger: Prototype<DrawerTriggerProps, DrawerTriggerExposes> =
  drawerTriggerProto as Prototype<DrawerTriggerProps, DrawerTriggerExposes>;
export const drawerContent = drawerContentProto as Prototype<
  DrawerContentProps,
  DrawerContentExposes
>;
export const drawerTitle: Prototype<DrawerTitleProps, DrawerTitleExposes> =
  drawerTitleProto as Prototype<DrawerTitleProps, DrawerTitleExposes>;
export const drawerDescription: Prototype<DrawerDescriptionProps, DrawerDescriptionExposes> =
  drawerDescriptionProto as Prototype<DrawerDescriptionProps, DrawerDescriptionExposes>;
export const drawerClose: Prototype<DrawerCloseProps, DrawerCloseExposes> =
  drawerCloseProto as Prototype<DrawerCloseProps, DrawerCloseExposes>;
export const drawerMask = drawerMaskProto as Prototype<DrawerMaskProps, DrawerMaskExposes>;
export const drawerHandle = drawerHandleProto as Prototype<DrawerHandleProps, DrawerHandleExposes>;
export const drawerHeader: Prototype<DrawerHeaderProps, DrawerHeaderExposes> =
  drawerHeaderProto as Prototype<DrawerHeaderProps, DrawerHeaderExposes>;
export const drawerFooter: Prototype<DrawerFooterProps, DrawerFooterExposes> =
  drawerFooterProto as Prototype<DrawerFooterProps, DrawerFooterExposes>;
export default drawerRoot;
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
