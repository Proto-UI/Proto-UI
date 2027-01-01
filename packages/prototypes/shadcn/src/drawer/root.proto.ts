import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDrawerRoot } from '@proto.ui/prototypes-base/drawer/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const drawerRoot = definePrototype({
  name: 'shadcn-drawer-root',
  setup(def) {
    asDrawerRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerRoot;
