import { definePrototype } from '@proto.ui/core';
import { asDrawerMask, type DrawerMaskExposes } from '@proto.ui/prototypes-base/drawer';
import { setupDrawerLeaveDuration } from './motion';
import type { DrawerMaskProps } from './types';
import { setupOverlayMask } from '../dialog/style';

export default definePrototype<DrawerMaskProps, DrawerMaskExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-drawer-mask',
  setup(def) {
    const leaveDuration = setupDrawerLeaveDuration(def);
    const behavior = asDrawerMask();
    setupOverlayMask(def);
    behavior.asTransition.configure({
      enterDuration: 500,
      leaveDuration,
      completion: { kind: 'presentation', timeoutMs: 1000 },
    });
    def.feedback.style.presence({
      owner: behavior.asTransition.presentationOwner,
      closed: { opacity: 0 },
      entered: { opacity: 1 },
      easing: [0.32, 0.72, 0, 1],
    });
  },
});
