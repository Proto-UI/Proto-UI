import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerMask } from '@proto.ui/prototypes-base/drawer/overlay/proto';
import { setupOverlayMaskPaint } from '../dialog/paint';
import { DRAWER_EASING, DRAWER_TIMING } from './motion';

const drawerMask = definePrototype({
  name: 'shadcn-drawer-mask',
  setup(def) {
    setupDrawerMask(def, {
      ...DRAWER_TIMING,
      path: { closed: { opacity: 0 }, entered: { opacity: 1 }, easing: DRAWER_EASING },
    });
    def.rule({ when: () => true, style: tw('fixed inset-0') });
    setupOverlayMaskPaint(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerMask;
