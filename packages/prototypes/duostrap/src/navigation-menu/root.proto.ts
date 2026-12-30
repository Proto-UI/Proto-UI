import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asNavigationMenuRoot,
  type NavigationMenuRootProps,
  type NavigationMenuRootExposes,
} from '@proto.ui/prototypes-base/navigation-menu';

export default definePrototype({
  name: 'duostrap-navigation-menu-root',
  setup(def) {
    asNavigationMenuRoot();
    def.rule({
      when: () => true,
      style: tw('relative flex min-w-0 flex-wrap items-center gap-[2px] mb-[20px]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<NavigationMenuRootProps, NavigationMenuRootExposes>;
