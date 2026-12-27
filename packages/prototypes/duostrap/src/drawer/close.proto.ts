import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerClose = definePrototype({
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
  name: 'duostrap-drawer-close',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerClose());
    return (r) => r.slot();
  },
});

export default drawerClose;
