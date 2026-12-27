import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerClose = definePrototype({
  name: 'brutalist-drawer-close',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerClose());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerClose;
