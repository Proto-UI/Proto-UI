import { definePrototype } from '@proto.ui/core/authoring';
import { setupMenuShortcut } from '../menu-shortcut';

const menubarShortcut = definePrototype({
  name: 'liquid-glass-menubar-shortcut',
  setup(def) {
    setupMenuShortcut(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default menubarShortcut;
