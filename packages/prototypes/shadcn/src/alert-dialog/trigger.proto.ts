import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogButtonPaint } from './action-paint';

const alertDialogTrigger = definePrototype({
  name: 'shadcn-alert-dialog-trigger',
  setup(def) {
    const command = asAlertDialogTrigger();
    def.rule({ when: () => true, style: tw('select-none') });
    setupAlertDialogButtonPaint(def, command, 'outline');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTrigger;
