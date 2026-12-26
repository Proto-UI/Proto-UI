import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerClose = definePrototype({
  name: 'shadcn-drawer-close',
  setup(def) {
    const { hovered, focusVisible, disabled } = asDrawerClose();
    setupDrawerCommandPaint(def, { hovered, focusVisible, disabled });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerClose;
