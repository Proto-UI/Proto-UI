import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNavigationMenuItem } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuItemProps, NavigationMenuItemExposes } from './types';
import { setupNavigationActionPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const navigationMenuItem = definePrototype({
  name: 'shadcn-navigation-menu-item',
  setup(def) {
    const behavior = asNavigationMenuItem();
    const states = {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
    };
    // Proto's action Item is not upstream's passive Item container. Use the
    // family's link grammar without replacing its actual Base action owner.
    useAuthoringCompat((raw) => {
      setupNavigationActionPaint(raw, states, 'item');
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<NavigationMenuItemProps, NavigationMenuItemExposes>;
navigationMenuItem.modules = asNavigationMenuItem.modules;

export default navigationMenuItem;
