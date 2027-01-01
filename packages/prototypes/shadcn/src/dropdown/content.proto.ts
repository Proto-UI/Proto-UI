import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { setupDropdownContent } from '@proto.ui/prototypes-base/dropdown/content/proto';
import { paintMenuPanel04 } from './menu-panel-authoring';
import type { ShadcnDropdownContentProps, ShadcnDropdownContentExposes } from './types';

const content = definePrototype({
  name: 'shadcn-dropdown-content',
  setup(def) {
    // P-SHADCN-DROPDOWN-MENU-CONTENT-BASE-INHERITANCE, P-SHADCN-DROPDOWN-MENU-CONTENT-CURRENT-BASE-DEVIATIONS
    // P-SHADCN-DROPDOWN-MENU-CONTENT-TRANSITION
    const { open, side } = setupDropdownContent(def, {
      appear: true,
      enterDuration: 100,
      leaveDuration: 100,
    });
    paintMenuPanel04(def, 'dropdown', open, side);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDropdownContentProps, ShadcnDropdownContentExposes>;
/** P-SHADCN-DROPDOWN-MENU-CONTENT-DIRECT-ENTRY; parity is bounded by P-SHADCN-DROPDOWN-MENU-CONTENT-COMPATIBILITY-SUBSET. */
export default content;
