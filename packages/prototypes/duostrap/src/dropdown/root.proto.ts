import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDropdownRoot,
  type DropdownRootProps,
  type DropdownRootExposes,
} from '@proto.ui/prototypes-base/dropdown';

export default definePrototype({
  name: 'duostrap-dropdown-root',
  setup(def) {
    asDropdownRoot();
    def.rule({ when: () => true, style: tw('relative inline-block') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DropdownRootProps, DropdownRootExposes>;
