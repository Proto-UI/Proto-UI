import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asDropdownRoot } from '@proto.ui/prototypes-base/dropdown';
import type { ShadcnDropdownRootExposes, ShadcnDropdownRootProps } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const dropdownRoot = definePrototype({
  name: 'shadcn-dropdown-root',
  setup(def) {
    // P-SHADCN-DROPDOWN-MENU-BASE-INHERITANCE,
    // P-SHADCN-DROPDOWN-MENU-CURRENT-BASE-DEVIATIONS
    asDropdownRoot();
    // Semantic-only Root transports selection without imposing a visual default
    // on parts whose independently adopted compatibility sources differ.
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnDropdownRootProps, ShadcnDropdownRootExposes>;
dropdownRoot.modules = asDropdownRoot.modules;

/** P-SHADCN-DROPDOWN-MENU-DIRECT-ENTRY; parity is bounded by P-SHADCN-DROPDOWN-MENU-COMPATIBILITY-SUBSET. */

export default dropdownRoot;
