import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogButtonPaint } from './action-paint';

const alertDialogCancel = definePrototype({
  name: 'shadcn-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    def.rule({ when: () => true, style: tw('select-none') });
    setupAlertDialogButtonPaint(def, command, 'outline');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogCancel;
