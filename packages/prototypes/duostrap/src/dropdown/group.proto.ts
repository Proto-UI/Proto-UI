import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';

const dropdownGroup = definePrototype({
  name: 'duostrap-dropdown-group',
  setup() {
    // A semantic grouping owner; historical menus add no group chrome.
    asDropdownGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownGroup;
