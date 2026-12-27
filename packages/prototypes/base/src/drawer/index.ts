import type { AsHookCaller, Prototype } from '@proto.ui/core';
import drawerTitleProto, { asDrawerTitle as asDrawerTitleProto } from './title.proto';
import drawerDescriptionProto, {
  asDrawerDescription as asDrawerDescriptionProto,
} from './description.proto';
import type {
  DrawerDescriptionAsHookContract,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerTitleAsHookContract,
  DrawerTitleExposes,
  DrawerTitleProps,
} from './types';
import drawerRoot from './root.proto';
import drawerTriggerProto, { asDrawerTrigger as asDrawerTriggerProto } from './trigger.proto';
import drawerCloseProto, { asDrawerClose as asDrawerCloseProto } from './close.proto';
import drawerFooterProto, { asDrawerFooter as asDrawerFooterProto } from './footer.proto';
import drawerHeaderProto, { asDrawerHeader as asDrawerHeaderProto } from './header.proto';
import type {
  DrawerCloseAsHookContract,
  DrawerCloseExposes,
  DrawerCloseProps,
  DrawerFooterAsHookContract,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerHeaderAsHookContract,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerTriggerAsHookContract,
  DrawerTriggerExposes,
  DrawerTriggerProps,
} from './types';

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
export const asDrawerTrigger: AsHookCaller<
  DrawerTriggerProps,
  DrawerTriggerExposes,
  DrawerTriggerAsHookContract
> = asDrawerTriggerProto as unknown as AsHookCaller<
  DrawerTriggerProps,
  DrawerTriggerExposes,
  DrawerTriggerAsHookContract
>;
export const drawerTrigger: Prototype<DrawerTriggerProps, DrawerTriggerExposes> =
  drawerTriggerProto as Prototype<DrawerTriggerProps, DrawerTriggerExposes>;
export { asDrawerMask, default as drawerMask } from './overlay.proto';
export { asDrawerContent, default as drawerContent } from './content.proto';
export const asDrawerTitle: AsHookCaller<
  DrawerTitleProps,
  DrawerTitleExposes,
  DrawerTitleAsHookContract
> = asDrawerTitleProto as unknown as AsHookCaller<
  DrawerTitleProps,
  DrawerTitleExposes,
  DrawerTitleAsHookContract
>;
export const drawerTitle: Prototype<DrawerTitleProps, DrawerTitleExposes> =
  drawerTitleProto as Prototype<DrawerTitleProps, DrawerTitleExposes>;
export const asDrawerDescription: AsHookCaller<
  DrawerDescriptionProps,
  DrawerDescriptionExposes,
  DrawerDescriptionAsHookContract
> = asDrawerDescriptionProto as unknown as AsHookCaller<
  DrawerDescriptionProps,
  DrawerDescriptionExposes,
  DrawerDescriptionAsHookContract
>;
export const drawerDescription: Prototype<DrawerDescriptionProps, DrawerDescriptionExposes> =
  drawerDescriptionProto as Prototype<DrawerDescriptionProps, DrawerDescriptionExposes>;
export const asDrawerClose: AsHookCaller<
  DrawerCloseProps,
  DrawerCloseExposes,
  DrawerCloseAsHookContract
> = asDrawerCloseProto as unknown as AsHookCaller<
  DrawerCloseProps,
  DrawerCloseExposes,
  DrawerCloseAsHookContract
>;
export const drawerClose: Prototype<DrawerCloseProps, DrawerCloseExposes> =
  drawerCloseProto as Prototype<DrawerCloseProps, DrawerCloseExposes>;

export { asDrawerHandle, useDrawerHandleEdgeStyle, default as drawerHandle } from './handle.proto';

export default drawerRoot;

export const asDrawerHeader: AsHookCaller<
  DrawerHeaderProps,
  DrawerHeaderExposes,
  DrawerHeaderAsHookContract
> = asDrawerHeaderProto as unknown as AsHookCaller<
  DrawerHeaderProps,
  DrawerHeaderExposes,
  DrawerHeaderAsHookContract
>;
export const drawerHeader: Prototype<DrawerHeaderProps, DrawerHeaderExposes> =
  drawerHeaderProto as Prototype<DrawerHeaderProps, DrawerHeaderExposes>;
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

export { setupDrawerTriggerCommand, setupDrawerCloseCommand } from './command';
