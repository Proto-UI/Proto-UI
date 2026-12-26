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
  name: 'base-drawer-close',
  setup() {
    asDrawerClose();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerClose;
