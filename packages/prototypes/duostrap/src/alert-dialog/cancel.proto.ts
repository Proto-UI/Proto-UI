import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupPopoverCommandPaint } from '../popover/command-paint';

const alertDialogCancel = definePrototype({
  name: 'duostrap-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    setupPopoverCommandPaint(def, command);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
