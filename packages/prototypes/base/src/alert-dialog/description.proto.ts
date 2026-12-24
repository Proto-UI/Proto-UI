import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { ALERT_DIALOG_FAMILY } from './authoring';

export const asAlertDialogDescription: AsHook<void> = defineAsHook({
  name: 'as-alert-dialog-description',
  setup(def) {
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'description' });
    asAccessible().part(ALERT_DIALOG_FAMILY, { key: 'description' });
  },
});

const alertDialogDescription = definePrototype({
  name: 'base-alert-dialog-description',
  setup() {
    asAlertDialogDescription();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogDescription;
