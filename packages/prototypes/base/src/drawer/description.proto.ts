import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DRAWER_FAMILY } from './authoring';

export const asDrawerDescription: AsHook<void> = defineAsHook({
  name: 'as-drawer-description',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'description' });
    asAccessible().part(DRAWER_FAMILY, { key: 'description' });
  },
});

const drawerDescription = definePrototype({
  name: 'base-drawer-description',
  setup() {
    asDrawerDescription();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerDescription;
