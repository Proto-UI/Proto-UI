import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertCommand } from './command-paint';

const alertDialogCancel = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-alert-dialog-cancel',
  setup(def) {
    setupAlertCommand(def, asAlertDialogCancel());
    return (r) => r.slot();
  },
});

export default alertDialogCancel;
