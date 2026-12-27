import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogAction } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

const alertDialogAction = definePrototype({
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
  name: 'brutalist-alert-dialog-action',
  setup(def) {
    const command = asAlertDialogAction();
    setupAlertDialogPaint(def, command, tw('bg-main text-main-foreground'));
    return (r) => r.slot();
  },
});

export default alertDialogAction;
