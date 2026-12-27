import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DRAWER_FAMILY } from './authoring';

export const asDrawerFooter: AsHook<void> = defineAsHook({
  name: 'as-drawer-footer',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'footer' });
  },
});

const drawerFooter = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-drawer-footer',
  setup() {
    asDrawerFooter();
    return (r) => r.slot();
  },
});

export default drawerFooter;
