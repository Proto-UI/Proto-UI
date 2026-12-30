import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDrawerRoot,
  type DrawerRootProps,
  type DrawerRootExposes,
} from '@proto.ui/prototypes-base/drawer';

export default definePrototype({
  name: 'duostrap-drawer-root',
  setup(def) {
    asDrawerRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerRootProps, DrawerRootExposes>;
