import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupPopoverCommandPaint } from '../popover/command-paint';

const alertDialogCancel = definePrototype({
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
  name: 'duostrap-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    setupPopoverCommandPaint(def, command);
    return (r) => r.slot();
  },
});

export default alertDialogCancel;
