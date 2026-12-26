import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerTrigger = definePrototype({
  name: 'shadcn-drawer-trigger',
  setup(def) {
    const { hovered, focusVisible, disabled } = asDrawerTrigger();
    setupDrawerCommandPaint(def, { hovered, focusVisible, disabled });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTrigger;
