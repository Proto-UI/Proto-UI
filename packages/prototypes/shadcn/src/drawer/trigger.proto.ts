import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerTrigger = definePrototype({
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
  name: 'shadcn-drawer-trigger',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerTrigger());
    return (r) => r.slot();
  },
});

export default drawerTrigger;
