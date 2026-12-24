import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownSeparator } from '@proto.ui/prototypes-base/dropdown/separator/proto';
import { MENU_SEPARATOR } from '../overlay-surface';

const dropdownSeparator = definePrototype({
  name: 'liquid-glass-dropdown-separator',
  setup(def) {
    asDropdownSeparator();
    def.rule({
      when: () => true,
      style: tw(MENU_SEPARATOR),
    });
    return () => null;
  },
});

export default dropdownSeparator;
