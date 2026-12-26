import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

const alertDialogCancel = definePrototype({
  name: 'brutalist-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    setupAlertDialogPaint(def, command, tw('bg-secondary-background text-foreground'));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
