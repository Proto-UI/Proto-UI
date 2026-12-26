import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupButtonVisual04 } from '../button/visual-authoring';

const drawerClose = definePrototype({
  name: 'duostrap-drawer-close',
  setup(def) {
    const state = asDrawerClose();
    setupButtonVisual04(def, state);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerClose;
