import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupAlertDialogCommand, type AlertDialogCommand } from './command';

export const asAlertDialogCancel: AsHook<AlertDialogCommand> = defineAsHook<AlertDialogCommand>({
  name: 'as-alert-dialog-cancel',
  setup(def) {
    return setupAlertDialogCommand(def, 'cancel');
  },
});

const alertDialogCancel = definePrototype({
  name: 'base-alert-dialog-cancel',
  setup() {
    asAlertDialogCancel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
