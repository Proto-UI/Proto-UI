import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertCommand } from './command-paint';

const alertDialogCancel = definePrototype({
  name: 'liquid-glass-alert-dialog-cancel',
  setup(def) {
    setupAlertCommand(def, asAlertDialogCancel());
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
