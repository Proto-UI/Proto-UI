import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerTrigger = definePrototype({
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
  name: 'duostrap-drawer-trigger',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerTrigger());
    return (r) => r.slot();
  },
});

export default drawerTrigger;
