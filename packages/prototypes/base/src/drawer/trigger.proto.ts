import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupDrawerCommand, type DrawerCommand } from './command';

export type { DrawerCommand };

export const asDrawerTrigger: AsHook<DrawerCommand> = defineAsHook<DrawerCommand>({
  name: 'as-drawer-trigger',
  setup(def) {
    return setupDrawerCommand(def, 'trigger');
  },
});

const drawerTrigger = definePrototype({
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
  name: 'base-drawer-trigger',
  setup() {
    asDrawerTrigger();
    return (r) => r.slot();
  },
});

export default drawerTrigger;
