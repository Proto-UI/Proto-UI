import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

const alertDialogAction = definePrototype({
  name: 'brutalist-alert-dialog-action',
  setup(def) {
    const command = asAlertDialogAction();
    setupAlertDialogPaint(def, command, tw('bg-main text-main-foreground'));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogAction;
