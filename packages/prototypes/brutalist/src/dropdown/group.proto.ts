import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';

const dropdownGroup = definePrototype({
  name: 'brutalist-dropdown-group',
  setup() {
    asDropdownGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownGroup;
