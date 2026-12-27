import { definePrototype } from '@proto.ui/core';
import { asContextMenuRoot } from '@proto.ui/prototypes-base/context-menu';
import type { ContextMenuRootProps, ContextMenuRootExposes } from './types';
import { setupShadcnStyleScope } from '../style-scope';

export default definePrototype<ContextMenuRootProps, ContextMenuRootExposes>({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'shadcn-context-menu-root',
  modules: asContextMenuRoot.modules,
  setup(def) {
    const behavior = asContextMenuRoot();
    setupShadcnStyleScope(def);
    return behavior.render;
  },
});
