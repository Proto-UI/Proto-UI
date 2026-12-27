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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-alert-dialog-title',
  setup() {
    asAlertDialogTitle();
    return (r) => r.slot();
  },
});

export default alertDialogTitle;
