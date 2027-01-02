import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import { asDropdownRoot } from '@proto.ui/prototypes-base/dropdown/root/proto';
import type { DropdownRootProps, DropdownRootExposes } from '@proto.ui/prototypes-base/dropdown';

const dropdownRoot = definePrototype({
  name: 'liquid-glass-dropdown-root',
  setup() {
    asDropdownRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownRoot as Prototype<DropdownRootProps, DropdownRootExposes>;
