import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DRAWER_FAMILY } from './authoring';

export const asDrawerHeader: AsHook<void> = defineAsHook({
  name: 'as-drawer-header',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'header' });
  },
});

const drawerHeader = definePrototype({
  name: 'base-drawer-header',
  setup() {
    asDrawerHeader();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerHeader;
