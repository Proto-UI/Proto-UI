import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

const alertDialogAction = definePrototype({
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
  name: 'duostrap-alert-dialog-action',
  setup(def) {
    const command = asAlertDialogAction();
    setupAlertDialogPaint(def, command, 'primary');
    return (r) => r.slot();
  },
});

export default alertDialogAction;
