import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

const alertDialogTrigger = definePrototype({
  name: 'duostrap-alert-dialog-trigger',
  setup(def) {
    const command = asAlertDialogTrigger();
    setupAlertDialogPaint(def, command, 'default');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTrigger;
