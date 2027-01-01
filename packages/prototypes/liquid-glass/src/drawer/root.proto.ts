import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerRoot } from '@proto.ui/prototypes-base/drawer/root/proto';

const drawerRoot = definePrototype({
  name: 'liquid-glass-drawer-root',
  setup(def) {
    asDrawerRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerRoot;
