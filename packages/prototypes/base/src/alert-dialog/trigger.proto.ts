import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupAlertDialogCommand, type AlertDialogCommand } from './command';

export const asAlertDialogTrigger: AsHook<AlertDialogCommand> = defineAsHook<AlertDialogCommand>({
  name: 'as-alert-dialog-trigger',
  setup(def) {
    return setupAlertDialogCommand(def, 'trigger');
  },
});

const alertDialogTrigger = definePrototype({
  name: 'base-alert-dialog-trigger',
  setup() {
    asAlertDialogTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTrigger;
