import { defineHook, tw } from '@proto.ui/core';
import { asOverlay } from '@proto.ui/hooks';
import { asTransition } from '../transition/as-transition.proto';
import type { TransitionHandles, TransitionProps } from '../transition/types';

// Transition 的 isPresent 是借用的 State，不能交给 Authoring 的 read.get。
// 即使宿主保留已关闭的视图，也以真实的 Transition 阶段决定 hidden。
const useTransitionVisibility = defineHook<TransitionProps, {}, {}, TransitionHandles>({
  name: 'useMaskTransitionVisibility',
  setup(def, transition) {
    def.rule({
      when: (w) => w.state(transition.isPresent).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  },
});

export function setupMaskPresence(layerRole: 'dialog-mask' | 'drawer-mask') {
  const overlay = asOverlay<TransitionProps>();
  overlay.configure({
    closeOnEscape: false,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    portal: true,
    modal: true,
    layerRole,
  });
  const transition = asTransition();
  useTransitionVisibility(transition);
  // C-LIFECYCLE-0002-I：Authoring 的第一次 Context 读取在子 hook 的 created
  // 之后。延后首次关闭决定，避免已打开的 Mask 在初始化时先离场。
  let initialized = false;
  overlay.bindPresence({
    enter: transition.controls.enter,
    leave() {
      if (initialized) transition.controls.leave();
    },
    present: transition.isPresent,
  });
  const sync = (open: boolean) => {
    const first = !initialized;
    initialized = true;
    if (open) overlay.openOverlay('mask.open');
    else if (first && !overlay.isOpen()) transition.controls.leave();
    else overlay.close('mask.close');
  };
  return { transition, sync };
}
