import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asNavigationMenuLink,
  type NavigationMenuLinkProps,
  type NavigationMenuLinkExposes,
} from '@proto.ui/prototypes-base/navigation-menu';
import { useNavigationEntryPaint } from './interaction-paint';

const navigationMenuLink = definePrototype({
  name: 'duostrap-navigation-menu-link',
  setup(def) {
    const behavior = asNavigationMenuLink();
    def.rule({
      when: () => true,
      style: tw(
        'block min-w-0 px-[20px] py-[4px] text-[14px] font-normal leading-[20px] text-foreground no-underline cursor-pointer outline-none break-words'
      ),
    });
    useNavigationEntryPaint({ behavior, link: true });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

// Base 的原生链接声明必须附着在已注册的 Authoring 原型上。
navigationMenuLink.modules = asNavigationMenuLink.modules;
export default navigationMenuLink as unknown as Prototype<
  NavigationMenuLinkProps,
  NavigationMenuLinkExposes
>;
