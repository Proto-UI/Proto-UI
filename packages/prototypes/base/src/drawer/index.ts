import type { AsHookCaller, Prototype } from '@proto.ui/core';
import drawerRootProto, { asDrawerRoot as asDrawerRootProto } from './root.proto';
import drawerTriggerProto, { asDrawerTrigger as asDrawerTriggerProto } from './trigger.proto';
import drawerMaskProto, { asDrawerMask as asDrawerMaskProto } from './overlay.proto';
import drawerContentProto, { asDrawerContent as asDrawerContentProto } from './content.proto';
import drawerTitleProto, { asDrawerTitle as asDrawerTitleProto } from './title.proto';
import drawerDescriptionProto, {
  asDrawerDescription as asDrawerDescriptionProto,
} from './description.proto';
import drawerHeaderProto, { asDrawerHeader as asDrawerHeaderProto } from './header.proto';
import drawerFooterProto, { asDrawerFooter as asDrawerFooterProto } from './footer.proto';
import drawerCloseProto, { asDrawerClose as asDrawerCloseProto } from './close.proto';
import drawerHandleProto, { asDrawerHandle as asDrawerHandleProto } from './handle.proto';
import type {
  DrawerRootAsHookContract,
  DrawerRootExposes,
  DrawerRootProps,
  DrawerTriggerAsHookContract,
  DrawerTriggerExposes,
  DrawerTriggerProps,
  DrawerMaskAsHookContract,
  DrawerMaskExposes,
  DrawerMaskProps,
  DrawerContentAsHookContract,
  DrawerContentExposes,
  DrawerContentProps,
  DrawerTitleAsHookContract,
  DrawerTitleExposes,
  DrawerTitleProps,
  DrawerDescriptionAsHookContract,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerHeaderAsHookContract,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerFooterAsHookContract,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerCloseAsHookContract,
  DrawerCloseExposes,
  DrawerCloseProps,
  DrawerHandleAsHookContract,
  DrawerHandleExposes,
  DrawerHandleProps,
} from './types';

export type {
  DrawerRootAsHookContract,
  DrawerRootExposes,
  DrawerRootProps,
  DrawerTriggerAsHookContract,
  DrawerTriggerExposes,
  DrawerTriggerProps,
  DrawerMaskAsHookContract,
  DrawerMaskExposes,
  DrawerMaskProps,
  DrawerContentAsHookContract,
  DrawerContentExposes,
  DrawerContentProps,
  DrawerTitleAsHookContract,
  DrawerTitleExposes,
  DrawerTitleProps,
  DrawerDescriptionAsHookContract,
  DrawerDescriptionExposes,
  DrawerDescriptionProps,
  DrawerHeaderAsHookContract,
  DrawerHeaderExposes,
  DrawerHeaderProps,
  DrawerFooterAsHookContract,
  DrawerFooterExposes,
  DrawerFooterProps,
  DrawerCloseAsHookContract,
  DrawerCloseExposes,
  DrawerCloseProps,
  DrawerHandleAsHookContract,
  DrawerHandleExposes,
  DrawerHandleProps,
  DrawerExtentLength,
  DrawerExtentUnit,
  DrawerSide,
} from './types';
export type { DrawerContextValue } from './authoring';

export { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';
export { asDrawerAcceptedSide } from './accepted-side.proto';

export const asDrawerRoot: AsHookCaller<
  DrawerRootProps,
  DrawerRootExposes,
  DrawerRootAsHookContract
> = asDrawerRootProto as unknown as AsHookCaller<
  DrawerRootProps,
  DrawerRootExposes,
  DrawerRootAsHookContract
>;
export const drawerRoot: Prototype<DrawerRootProps, DrawerRootExposes> =
  drawerRootProto as Prototype<DrawerRootProps, DrawerRootExposes>;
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
export const asDrawerMask: AsHookCaller<
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerMaskAsHookContract
> = asDrawerMaskProto as unknown as AsHookCaller<
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerMaskAsHookContract
>;
export const drawerMask: Prototype<DrawerMaskProps, DrawerMaskExposes> =
  drawerMaskProto as Prototype<DrawerMaskProps, DrawerMaskExposes>;
export const asDrawerContent: AsHookCaller<
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentAsHookContract
> = asDrawerContentProto as unknown as AsHookCaller<
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentAsHookContract
>;
export const drawerContent: Prototype<DrawerContentProps, DrawerContentExposes> =
  drawerContentProto as Prototype<DrawerContentProps, DrawerContentExposes>;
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
export const asDrawerHandle: AsHookCaller<
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerHandleAsHookContract
> = asDrawerHandleProto as unknown as AsHookCaller<
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerHandleAsHookContract
>;
export const drawerHandle: Prototype<DrawerHandleProps, DrawerHandleExposes> =
  drawerHandleProto as Prototype<DrawerHandleProps, DrawerHandleExposes>;

export default drawerRoot;
