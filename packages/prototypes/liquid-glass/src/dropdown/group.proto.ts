import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownGroup } from '@proto.ui/prototypes-base/dropdown/group/proto';

const dropdownGroup = definePrototype({
  name: 'liquid-glass-dropdown-group',
  setup(def) {
    asDropdownGroup();
    def.rule({
      when: () => true,
      style: tw('min-w-0 py-1 text-sm text-secondary-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownGroup;
