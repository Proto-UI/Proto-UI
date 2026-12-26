import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupAlertDialogCommand, type AlertDialogCommand } from './command';

export const asAlertDialogAction: AsHook<AlertDialogCommand> = defineAsHook<AlertDialogCommand>({
  name: 'as-alert-dialog-action',
  setup(def) {
    return setupAlertDialogCommand(def, 'action');
  },
});

const alertDialogAction = definePrototype({
  name: 'base-alert-dialog-action',
  setup() {
    asAlertDialogAction();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogAction;
