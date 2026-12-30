import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asNavigationMenuRoot } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuRootProps, NavigationMenuRootExposes } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';
import { NAVIGATION_CONTENT_PAINT } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const navigationMenuRoot = definePrototype({
  name: 'shadcn-navigation-menu-root',
  setup(def) {
    asNavigationMenuRoot();
    useAuthoringCompat((raw) => {
      raw.context.provide(NAVIGATION_CONTENT_PAINT, { content: false });
    });
    setupShadcnStyleScope04(def);
    def.rule({
      when: () => true,
      style: tw('relative flex max-w-max flex-1 items-center justify-center gap-1'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<NavigationMenuRootProps, NavigationMenuRootExposes>;
navigationMenuRoot.modules = asNavigationMenuRoot.modules;

export default navigationMenuRoot;
