import { definePrototype, tw } from '@proto.ui/core';
import {
  asDrawerRoot,
  type DrawerRootProps,
  type DrawerRootExposes,
} from '@proto.ui/prototypes-base/drawer';

export default definePrototype<DrawerRootProps, DrawerRootExposes>({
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
  name: 'liquid-glass-drawer-root',
  setup(def) {
    const behavior = asDrawerRoot();
    def.feedback.style.use(tw('relative inline-flex min-w-0'));
  },
});
