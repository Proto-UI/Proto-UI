import type { AsHookCaller, DefHandle, Prototype } from '@proto.ui/core';
import { projectHook, projectMask } from '../dialog/projection';
import drawerContentProto, { asDrawerContent as content } from './content.proto';
import drawerHandleProto, { asDrawerHandle as handle, handleStyle } from './handle.proto';
import type {
  DrawerContentAsHookContract,
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentHandles,
} from './types';
import drawerMaskProto, { asDrawerMask as asDrawerMaskProto } from './overlay.proto';
import type {
  DrawerHandleAsHookContract,
  DrawerHandleExposes,
  DrawerHandleProps,
  DrawerMaskAsHookContract,
  DrawerMaskExposes,
  DrawerMaskHandles,
  DrawerMaskProps,
} from './types';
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
import drawerRootProto, { asDrawerRoot as asDrawerRootProto } from './root.proto';
import type { DrawerRootProps, DrawerRootExposes, DrawerRootAsHookContract } from './types';
import { asDrawerAcceptedSide as captureDrawerSide } from './accepted-side.proto';
import { drawerSideValue, observeDrawerSide } from './side-observation';
import type { DrawerAcceptedSideObservation, DrawerSide } from './types';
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
export const asDrawerRoot = asDrawerRootProto as unknown as AsHookCaller<
  DrawerRootProps,
  DrawerRootExposes,
  DrawerRootAsHookContract
>;
export const drawerRoot = drawerRootProto as Prototype<DrawerRootProps, DrawerRootExposes>;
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
export const asDrawerMask = projectMask(asDrawerMaskProto) as unknown as AsHookCaller<
  DrawerMaskProps,
  DrawerMaskExposes,
  DrawerMaskAsHookContract,
  DrawerMaskHandles
>;
export const drawerMask = drawerMaskProto as Prototype<DrawerMaskProps, DrawerMaskExposes>;
export const asDrawerContent = projectHook(
  content,
  ({ acceptedSide, stateHandles, asTransition }) => ({
    acceptedSide,
    stateHandles,
    asTransition,
  })
) as unknown as AsHookCaller<
  DrawerContentProps,
  DrawerContentExposes,
  DrawerContentAsHookContract,
  DrawerContentHandles
>;
export const drawerContent = drawerContentProto as Prototype<
  DrawerContentProps,
  DrawerContentExposes
>;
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

export const asDrawerHandle = handle as unknown as AsHookCaller<
  DrawerHandleProps,
  DrawerHandleExposes,
  DrawerHandleAsHookContract
>;
export const drawerHandle = drawerHandleProto as Prototype<DrawerHandleProps, DrawerHandleExposes>;
export function useDrawerHandleEdgeStyle(
  def: DefHandle<DrawerHandleProps, DrawerHandleExposes>,
  options: { bottom?: boolean } = {}
): void {
  const behavior = asDrawerHandle();
  const side = behavior.getState!('side')!;
  const focusVisible = behavior.getState!('focusVisible')!;
  def.feedback.style.use(handleStyle.base);
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(handleStyle.focus),
  });
  // 静态样式收集器需要每条规则对应的方向和样式。
  if (options.bottom !== false)
    def.rule({
      when: (w) => w.state(side).eq('bottom'),
      intent: (i) => i.feedback.style.use(handleStyle.edges.bottom),
    });
  def.rule({
    when: (w) => w.state(side).eq('top'),
    intent: (i) => i.feedback.style.use(handleStyle.edges.top),
  });
  def.rule({
    when: (w) => w.state(side).eq('left'),
    intent: (i) => i.feedback.style.use(handleStyle.edges.left),
  });
  def.rule({
    when: (w) => w.state(side).eq('right'),
    intent: (i) => i.feedback.style.use(handleStyle.edges.right),
  });
}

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

// 公开入口只返回冻结的观察接口，不透传桥接层的可写状态和 getState。
export const asDrawerAcceptedSide = projectHook(
  captureDrawerSide,
  (capture): DrawerAcceptedSideObservation => {
    const side = capture.getState?.('acceptedSide');
    if (side) return observeDrawerSide(side);
    let current: DrawerSide | null = null;
    capture.observeSide((value) => {
      current = drawerSideValue(value);
    });
    return Object.freeze({
      read: () => current,
      observe: (listener: (side: DrawerSide | null) => void) =>
        capture.observeSide((value) => listener(drawerSideValue(value))),
    });
  }
);
export type { DrawerSide, DrawerAcceptedSideObservation } from './types';
