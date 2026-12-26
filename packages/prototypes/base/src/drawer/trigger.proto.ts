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
  name: 'base-drawer-trigger',
  setup() {
    asDrawerTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerTrigger;
