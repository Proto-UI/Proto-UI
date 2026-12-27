import { definePrototype } from '@proto.ui/core';
import { asContextMenuContent } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuContentProps, ContextMenuContentExposes } from './types';
import { setupMenuSurface, setupMenuOpenPaint } from '../dropdown/visual';

export default definePrototype<ContextMenuContentProps, ContextMenuContentExposes>({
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
  name: 'shadcn-context-menu-content',
  modules: asContextMenuContent.modules,
  setup(def) {
    const behavior = asContextMenuContent();
    behavior.asTransition.configure({ enterDuration: 0, leaveDuration: 100 });
    setupMenuSurface(def, 'context-menu');
    setupMenuOpenPaint(def, behavior.stateHandles.open, true);
  },
});
