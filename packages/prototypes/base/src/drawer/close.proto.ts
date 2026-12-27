import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupDrawerCommand, type DrawerCommand } from './command';

export type { DrawerCommand };

export const asDrawerClose: AsHook<DrawerCommand> = defineAsHook<DrawerCommand>({
  name: 'as-drawer-close',
  setup(def) {
    return setupDrawerCommand(def, 'close');
  },
});

const drawerClose = definePrototype({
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
  name: 'base-drawer-close',
  setup() {
    asDrawerClose();
    return (r) => r.slot();
  },
});

export default drawerClose;
