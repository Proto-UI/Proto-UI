import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asDropdownRoot,
  type DropdownRootProps,
  type DropdownRootExposes,
} from '@proto.ui/prototypes-base/dropdown';

const dropdownRoot = definePrototype({
  name: 'liquid-glass-dropdown-root',
  setup() {
    asDropdownRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownRoot as Prototype<DropdownRootProps, DropdownRootExposes>;
