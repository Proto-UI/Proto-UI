import { definePrototype } from '@proto.ui/core';
import { asMenubarContent } from '@proto.ui/prototypes-base/menubar';
import type { MenubarContentProps, MenubarContentExposes } from './types';
import { setupMenuSurface, setupMenuOpenPaint } from '../dropdown/visual';
export default definePrototype<MenubarContentProps, MenubarContentExposes>({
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
  name: 'shadcn-menubar-content',
  modules: asMenubarContent.modules,
  setup(def) {
    const behavior = asMenubarContent();
    setupMenuSurface(def, 'menubar');
    setupMenuOpenPaint(def, behavior.getState!('open')!, false);
    return behavior.render;
  },
});
