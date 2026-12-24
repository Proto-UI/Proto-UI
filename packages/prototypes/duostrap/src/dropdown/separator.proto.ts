import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownSeparator } from '@proto.ui/prototypes-base/dropdown/separator/proto';

const dropdownSeparator = definePrototype({
  name: 'duostrap-dropdown-separator',
  setup(def) {
    asDropdownSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]'),
    });
    return () => null;
  },
});

export default dropdownSeparator;
