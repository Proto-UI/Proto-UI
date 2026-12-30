import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownRoot } from '@proto.ui/prototypes-base/dropdown';

const dropdownRoot = definePrototype({
  name: 'brutalist-dropdown-root',
  setup(def) {
    // P-BRUTALIST-DROPDOWN-MENU-BASE-INHERITANCE
    asDropdownRoot();
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-DROPDOWN-MENU-ENTRY */

export default dropdownRoot;
