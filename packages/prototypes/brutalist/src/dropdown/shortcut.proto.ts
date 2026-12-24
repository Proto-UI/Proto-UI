import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';

const dropdownShortcut = definePrototype({
  name: 'brutalist-dropdown-shortcut',
  setup(def) {
    asDropdownShortcut();
    def.rule({
      when: () => true,
      style: tw('ml-auto text-xs font-medium tracking-widest'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownShortcut;
