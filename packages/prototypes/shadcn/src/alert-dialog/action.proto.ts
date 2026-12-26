import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogButtonPaint } from './action-paint';

const alertDialogAction = definePrototype({
  name: 'shadcn-alert-dialog-action',
  setup(def) {
    const command = asAlertDialogAction();
    def.rule({ when: () => true, style: tw('select-none') });
    setupAlertDialogButtonPaint(def, command, 'default');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogAction;
