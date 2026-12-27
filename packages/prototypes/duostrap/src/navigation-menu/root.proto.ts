import { definePrototype, tw } from '@proto.ui/core';
import {
  asNavigationMenuRoot,
  type NavigationMenuRootProps,
  type NavigationMenuRootExposes,
} from '@proto.ui/prototypes-base/navigation-menu';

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
  name: 'duostrap-navigation-menu-root',
  modules: asNavigationMenuRoot.modules,
  setup(def) {
    const behavior = asNavigationMenuRoot();
    def.feedback.style.use(tw('relative flex min-w-0 flex-wrap items-center gap-[2px] mb-[20px]'));
    return behavior.render;
  },
});
