import { definePrototype, tw } from '@proto.ui/core';
import {
  asContextMenuRoot,
  type ContextMenuRootProps,
  type ContextMenuRootExposes,
} from '@proto.ui/prototypes-base/context-menu';

export default definePrototype<ContextMenuRootProps, ContextMenuRootExposes>({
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
  name: 'liquid-glass-context-menu-root',
  modules: asContextMenuRoot.modules,
  setup(def) {
    const behavior = asContextMenuRoot();
    def.feedback.style.use(tw('relative flex min-w-0 flex-wrap items-center gap-1'));
    return behavior.render;
  },
});
