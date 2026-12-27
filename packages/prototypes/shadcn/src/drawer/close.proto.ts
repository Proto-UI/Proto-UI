import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerClose } from '@proto.ui/prototypes-base/drawer/close/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerClose = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-drawer-close',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerClose());
    return (r) => r.slot();
  },
});

export default drawerClose;
