import { definePrototype, tw } from '@proto.ui/core';
import {
  asDrawerMask,
  type DrawerMaskProps,
  type DrawerMaskExposes,
} from '@proto.ui/prototypes-base/drawer';
import { sheetEasing, sheetTiming } from './motion';

export default definePrototype<DrawerMaskProps, DrawerMaskExposes>({
  name: 'liquid-glass-drawer-mask',
  setup(def) {
    const behavior = asDrawerMask();
    def.feedback.style.use(tw('fixed inset-0 bg-dim'));
    behavior.asTransition.configure({
      ...sheetTiming,
      completion: { kind: 'presentation', timeoutMs: 1000 },
    });
    def.feedback.style.presence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      easing: sheetEasing,
    });
  },
});
