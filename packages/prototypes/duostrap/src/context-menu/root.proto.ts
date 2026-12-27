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
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-context-menu-root',
  modules: asContextMenuRoot.modules,
  setup(def) {
    const behavior = asContextMenuRoot();
    def.feedback.style.use(tw('relative inline-block min-w-0'));
    return behavior.render;
  },
});
