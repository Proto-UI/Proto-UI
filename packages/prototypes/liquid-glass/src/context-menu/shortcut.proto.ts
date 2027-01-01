import { definePrototype } from '@proto.ui/core/authoring';
import { setupMenuShortcut } from '../menu-shortcut';

const contextMenuShortcut = definePrototype({
  name: 'liquid-glass-context-menu-shortcut',
  setup(def) {
    setupMenuShortcut(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default contextMenuShortcut;
