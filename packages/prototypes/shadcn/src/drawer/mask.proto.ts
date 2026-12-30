import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDrawerMask, type DrawerMaskExposes } from '@proto.ui/prototypes-base/drawer';
import { setupDrawerLeaveDuration } from './motion';
import type { DrawerMaskProps } from './types';
import { setupOverlayMask } from '../dialog/style';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const drawerMask = definePrototype({
  name: 'shadcn-drawer-mask',
  setup(def) {
    let leaveDuration!: ReturnType<typeof setupDrawerLeaveDuration>;
    useAuthoringCompat((raw) => {
      leaveDuration = setupDrawerLeaveDuration(raw);
    });
    const behavior = asDrawerMask();
    useAuthoringCompat((raw) => {
      setupOverlayMask(raw);
      behavior.asTransition.configure({
        enterDuration: 500,
        leaveDuration,
        completion: { kind: 'presentation', timeoutMs: 1000 },
      });
      raw.feedback.style.presence({
        owner: behavior.asTransition.presentationOwner,
        closed: { opacity: 0 },
        entered: { opacity: 1 },
        easing: [0.32, 0.72, 0, 1],
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerMaskProps, DrawerMaskExposes>;

export default drawerMask;
