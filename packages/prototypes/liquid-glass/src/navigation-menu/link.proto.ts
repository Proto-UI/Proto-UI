import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asNavigationMenuLink,
  type NavigationMenuLinkProps,
  type NavigationMenuLinkExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationEntryPaint } from './interaction-paint';

const navigationMenuLink = definePrototype({
  name: 'liquid-glass-navigation-menu-link',
  setup(def) {
    const behavior = asNavigationMenuLink();
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 cursor-pointer select-none items-center rounded-xl px-3 py-2 text-sm font-medium text-secondary-foreground text-left no-underline outline-none transition-colors break-words'
      ),
    });
    useNavigationEntryPaint({ states: behavior.stateHandles!, link: true });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

// Authoring 的模块探测无法展开 Base 的 Core 钩子。保留原型身份和 NativeLink 声明。
navigationMenuLink.modules = asNavigationMenuLink.modules;
export default navigationMenuLink as unknown as Prototype<
  NavigationMenuLinkProps,
  NavigationMenuLinkExposes
>;
