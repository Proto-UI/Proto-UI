import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asDrawerRoot, type DrawerRootExposes } from '@proto.ui/prototypes-base/drawer';
import type { DrawerRootProps } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const drawerRoot = definePrototype({
  name: 'shadcn-drawer-root',
  setup(def) {
    asDrawerRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerRootProps, DrawerRootExposes>;

export default drawerRoot;
