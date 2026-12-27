import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

// Passive family Button paint; the inherited AlertDialog command keeps sole trigger ownership.
const alertDialogTrigger = definePrototype({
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
  name: 'brutalist-alert-dialog-trigger',
  setup(def) {
    const command = asAlertDialogTrigger();
    setupAlertDialogPaint(def, command, tw('bg-main text-main-foreground'));
    return (r) => r.slot();
  },
});

export default alertDialogTrigger;
