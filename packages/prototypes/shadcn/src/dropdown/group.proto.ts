import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const dropdownGroup = definePrototype({
  name: 'shadcn-dropdown-group',
  setup(def) {
    asDropdownGroup();
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownGroup;
