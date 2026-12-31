import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogRoot } from '@proto.ui/prototypes-base/alert-dialog/root/proto';

const alertDialogRoot = definePrototype({
  name: 'duostrap-alert-dialog-root',
  setup() {
    asAlertDialogRoot();
    // Semantic open owner only; the modal surface belongs to Content.
    return (r) => r.slot();
  },
});

export default alertDialogRoot;
