import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { ALERT_DIALOG_FAMILY } from './authoring';

export const asAlertDialogTitle: AsHook<void> = defineAsHook({
  name: 'as-alert-dialog-title',
  setup(def) {
    def.anatomy.claim(ALERT_DIALOG_FAMILY, { role: 'title' });
    const accessible = asAccessible();
    accessible.part(ALERT_DIALOG_FAMILY, { key: 'title' });
    accessible.nameFromContent();
  },
});

const alertDialogTitle = definePrototype({
  name: 'base-alert-dialog-title',
  setup() {
    asAlertDialogTitle();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTitle;
