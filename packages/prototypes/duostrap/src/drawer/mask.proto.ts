import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerMask } from '@proto.ui/prototypes-base/drawer/overlay/proto';

const drawerMask = definePrototype({
  name: 'duostrap-drawer-mask',
  setup(def) {
    setupDrawerMask(def, {
      enterDuration: 150,
      leaveDuration: 150,
      path: { closed: { opacity: 0 }, entered: { opacity: 1 }, easing: [0, 0, 1, 1] },
    });
    def.rule({ when: () => true, style: tw('fixed inset-0 bg-black/80') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerMask;
