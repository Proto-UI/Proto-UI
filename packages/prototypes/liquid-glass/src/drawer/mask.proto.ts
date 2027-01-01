import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerMask } from '@proto.ui/prototypes-base/drawer/overlay/proto';
import { sheetEasing, sheetTiming } from './motion';

const drawerMask = definePrototype({
  name: 'liquid-glass-drawer-mask',
  setup(def) {
    setupDrawerMask(def, {
      ...sheetTiming,
      path: { closed: { opacity: 0 }, entered: { opacity: 1 }, easing: sheetEasing },
    });
    def.rule({ when: () => true, style: tw('fixed inset-0 bg-dim') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerMask;
