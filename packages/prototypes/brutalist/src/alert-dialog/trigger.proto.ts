import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogTrigger } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupAlertDialogPaint } from './command-paint';

// Passive family Button paint; the inherited AlertDialog command keeps sole trigger ownership.
const alertDialogTrigger = definePrototype({
  name: 'brutalist-alert-dialog-trigger',
  setup(def) {
    const command = asAlertDialogTrigger();
    setupAlertDialogPaint(def, command, tw('bg-main text-main-foreground'));
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogTrigger;
