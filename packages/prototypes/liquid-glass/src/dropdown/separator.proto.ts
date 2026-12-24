import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownSeparator } from '@proto.ui/prototypes-base/dropdown/separator/proto';

const dropdownSeparator = definePrototype({
  name: 'liquid-glass-dropdown-separator',
  setup(def) {
    asDropdownSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-2 my-1 h-px bg-border'),
    });
    return () => null;
  },
});

export default dropdownSeparator;
