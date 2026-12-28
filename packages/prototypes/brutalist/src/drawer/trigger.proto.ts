import { definePrototype } from '@proto.ui/core/authoring';
import { asDrawerTrigger } from '@proto.ui/prototypes-base/drawer/trigger/proto';
import { setupDrawerCommandPaint } from './command-paint';

const drawerTrigger = definePrototype({
  name: 'brutalist-drawer-trigger',
  setup(def) {
    setupDrawerCommandPaint(def, asDrawerTrigger());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTrigger;
