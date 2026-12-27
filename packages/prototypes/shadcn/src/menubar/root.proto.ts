import { definePrototype } from '@proto.ui/core';
import { asMenubarRoot } from '@proto.ui/prototypes-base/menubar';
import type { MenubarRootProps, MenubarRootExposes } from './types';
import { setupMenubarRootPaint } from './visual';
export default definePrototype<MenubarRootProps, MenubarRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-menubar-root',
  modules: asMenubarRoot.modules,
  setup(def) {
    const behavior = asMenubarRoot();
    setupMenubarRootPaint(def);
    return behavior.render;
  },
});
