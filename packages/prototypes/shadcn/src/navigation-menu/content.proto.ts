import { definePrototype } from '@proto.ui/core';
import { asNavigationMenuContent } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuContentProps, NavigationMenuContentExposes } from './types';
import { NAVIGATION_CONTENT_PAINT, setupNavigationContentPaint } from './visual';

export default definePrototype<NavigationMenuContentProps, NavigationMenuContentExposes>({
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
  name: 'shadcn-navigation-menu-content',
  modules: asNavigationMenuContent.modules,
  setup(def) {
    const behavior = asNavigationMenuContent();
    def.context.provide(NAVIGATION_CONTENT_PAINT, { content: true });
    setupNavigationContentPaint(def, behavior.getState!('open')!);
    return behavior.render;
  },
});
