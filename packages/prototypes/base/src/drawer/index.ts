import type { AsHookCaller, Prototype } from '@proto.ui/core';
import drawerRoot from './root.proto';
import drawerFooterProto, { asDrawerFooter as asDrawerFooterProto } from './footer.proto';
import type { DrawerFooterAsHookContract, DrawerFooterExposes, DrawerFooterProps } from './types';

export type {
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerHandleAsHookContract,
  DrawerCloseAsHookContract,
  DrawerCloseExposes,
  DrawerCloseProps,
  DrawerContentAsHookContract,
  DrawerContentExposes,
  DrawerContentHandles,
  DrawerContentProps,
  DrawerDescriptionAsHookContract,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerMaskAsHookContract,
  DrawerMaskExposes,
  DrawerMaskHandles,
  DrawerMaskProps,
  DrawerRootAsHookContract,
  DrawerRootExposes,
  DrawerRootProps,
  DrawerTitleAsHookContract,
  DrawerTitleExposes,
  DrawerTitleProps,
  DrawerTriggerAsHookContract,
  DrawerTriggerExposes,
  DrawerTriggerProps,
} from './types';
export type { DrawerContextValue } from './shared';

export { DRAWER_CONTEXT, DRAWER_FAMILY } from './shared';
export { asDrawerRoot, default as drawerRoot } from './root.proto';
export { asDrawerTrigger, default as drawerTrigger } from './trigger.proto';
export { asDrawerMask, default as drawerMask } from './overlay.proto';
export { asDrawerContent, default as drawerContent } from './content.proto';
export { asDrawerTitle, default as drawerTitle } from './title.proto';
export { asDrawerDescription, default as drawerDescription } from './description.proto';
export { asDrawerClose, default as drawerClose } from './close.proto';

export { asDrawerHandle, useDrawerHandleEdgeStyle, default as drawerHandle } from './handle.proto';

export default drawerRoot;

export { asDrawerHeader, default as drawerHeader } from './header.proto';
export type { DrawerHeaderProps, DrawerHeaderExposes, DrawerHeaderAsHookContract } from './types';

export const asDrawerFooter: AsHookCaller<
  DrawerFooterProps,
  DrawerFooterExposes,
  DrawerFooterAsHookContract
> = asDrawerFooterProto as unknown as AsHookCaller<
  DrawerFooterProps,
  DrawerFooterExposes,
  DrawerFooterAsHookContract
>;
export const drawerFooter: Prototype<DrawerFooterProps, DrawerFooterExposes> =
  drawerFooterProto as Prototype<DrawerFooterProps, DrawerFooterExposes>;
export type { DrawerFooterProps, DrawerFooterExposes, DrawerFooterAsHookContract } from './types';

export { asDrawerAcceptedSide } from './accepted-side.proto';
export type { DrawerSide, DrawerAcceptedSideObservation } from './types';
