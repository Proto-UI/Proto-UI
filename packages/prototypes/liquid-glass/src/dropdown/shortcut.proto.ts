import { definePrototype } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';
import { setupMenuShortcut } from '../menu-shortcut';

const dropdownShortcut = definePrototype({
  name: 'liquid-glass-dropdown-shortcut',
  setup(def) {
    asDropdownShortcut();
    setupMenuShortcut(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownShortcut;
