import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asNavigationMenuItem,
  type NavigationMenuItemProps,
  type NavigationMenuItemExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationEntryPaint } from './interaction-paint';

export default definePrototype({
  name: 'duostrap-navigation-menu-item',
  setup(def) {
    const behavior = asNavigationMenuItem();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 px-[20px] py-[3px] text-[14px] font-normal leading-[20px] text-foreground whitespace-nowrap cursor-pointer select-none outline-none'
      ),
    });
    useNavigationEntryPaint({ behavior, link: false });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<NavigationMenuItemProps, NavigationMenuItemExposes>;
