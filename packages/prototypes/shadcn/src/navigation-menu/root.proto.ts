import { definePrototype, tw } from '@proto.ui/core';
import { asNavigationMenuRoot } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuRootProps, NavigationMenuRootExposes } from './types';
import { setupShadcnStyleScope } from '../style-scope';
import { NAVIGATION_CONTENT_PAINT } from './visual';

export default definePrototype<NavigationMenuRootProps, NavigationMenuRootExposes>({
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
  name: 'shadcn-navigation-menu-root',
  modules: asNavigationMenuRoot.modules,
  setup(def) {
    const behavior = asNavigationMenuRoot();
    def.context.provide(NAVIGATION_CONTENT_PAINT, { content: false });
    setupShadcnStyleScope(def);
    def.feedback.style.use(tw('relative flex max-w-max flex-1 items-center justify-center gap-1'));
    return behavior.render;
  },
});
