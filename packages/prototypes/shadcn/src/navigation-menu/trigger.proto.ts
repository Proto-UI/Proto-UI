import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNavigationMenuTrigger } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuTriggerProps, NavigationMenuTriggerExposes } from './types';
import { setupNavigationActionPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const navigationMenuTrigger = definePrototype({
  name: 'shadcn-navigation-menu-trigger',
  setup(def) {
    const behavior = asNavigationMenuTrigger();
    const states = {
      disabled: behavior.getState!('disabled')!,
      focused: behavior.getState!('focused')!,
      focusVisible: behavior.getState!('focusVisible')!,
      expanded: behavior.getState!('expanded')!,
    };
    useAuthoringCompat((raw) => {
      setupNavigationActionPaint(raw, states, 'trigger');
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<NavigationMenuTriggerProps, NavigationMenuTriggerExposes>;
navigationMenuTrigger.modules = asNavigationMenuTrigger.modules;

export default navigationMenuTrigger;
