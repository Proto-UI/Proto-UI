import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asNavigationMenuItem,
  type NavigationMenuItemProps,
  type NavigationMenuItemExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationEntryPaint } from './interaction-paint';

const navigationMenuItem = definePrototype({
  name: 'liquid-glass-navigation-menu-item',
  setup(def) {
    const behavior = asNavigationMenuItem();
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 cursor-pointer select-none items-center rounded-xl px-3 py-2 text-sm font-medium text-secondary-foreground text-left outline-none transition-colors break-words'
      ),
    });
    useNavigationEntryPaint({ states: behavior.stateHandles!, link: false });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default navigationMenuItem as Prototype<NavigationMenuItemProps, NavigationMenuItemExposes>;
