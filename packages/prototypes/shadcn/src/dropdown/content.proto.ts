import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDropdownContent } from '@proto.ui/prototypes-base/dropdown';
import type { ShadcnDropdownContentExposes, ShadcnDropdownContentProps } from './types';
import { setupMenuSurface, setupMenuOpenPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const dropdownContent = definePrototype({
  name: 'shadcn-dropdown-content',
  setup(def) {
    // P-SHADCN-DROPDOWN-MENU-CONTENT-BASE-INHERITANCE,
    // P-SHADCN-DROPDOWN-MENU-CONTENT-CURRENT-BASE-DEVIATIONS
    const dropdown = asDropdownContent();
    // P-SHADCN-DROPDOWN-MENU-CONTENT-TRANSITION
    dropdown.asTransition.configure({ enterDuration: 100, leaveDuration: 100 });
    useAuthoringCompat((raw) => {
      const { open } = dropdown.stateHandles;
      setupMenuSurface(raw, 'dropdown');
      setupMenuOpenPaint(raw, open, true);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDropdownContentProps, ShadcnDropdownContentExposes>;
dropdownContent.modules = asDropdownContent.modules;

/** P-SHADCN-DROPDOWN-MENU-CONTENT-DIRECT-ENTRY; parity is bounded by P-SHADCN-DROPDOWN-MENU-CONTENT-COMPATIBILITY-SUBSET. */

export default dropdownContent;
