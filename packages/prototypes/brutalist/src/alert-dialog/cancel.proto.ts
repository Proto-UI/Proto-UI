import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogCancel } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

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
  name: 'brutalist-alert-dialog-cancel',
  setup(def) {
    const command = asAlertDialogCancel();
    setupAlertDialogPaint(def, command, tw('bg-secondary-background text-foreground'));
    return (r) => r.slot();
  },
});

export default alertDialogCancel;
