import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNavigationMenuLink } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuLinkProps, NavigationMenuLinkExposes } from './types';
import { setupNavigationActionPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const navigationMenuLink = definePrototype({
  name: 'shadcn-navigation-menu-link',
  setup(def) {
    const behavior = asNavigationMenuLink();
    const states = {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
    };
    useAuthoringCompat((raw) => {
      setupNavigationActionPaint(raw, states, 'link');
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<NavigationMenuLinkProps, NavigationMenuLinkExposes>;
navigationMenuLink.modules = asNavigationMenuLink.modules;

export default navigationMenuLink;
