import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DRAWER_FAMILY } from './authoring';

export const asDrawerTitle: AsHook<void> = defineAsHook({
  name: 'as-drawer-title',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'title' });
    const accessible = asAccessible();
    accessible.part(DRAWER_FAMILY, { key: 'title' });
    accessible.nameFromContent();
  },
});

const drawerTitle = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-drawer-title',
  setup() {
    asDrawerTitle();
    return (r) => r.slot();
  },
});

export default drawerTitle;
