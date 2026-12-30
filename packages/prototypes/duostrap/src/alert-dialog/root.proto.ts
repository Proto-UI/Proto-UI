import { definePrototype } from '@proto.ui/core/authoring';
import { asAlertDialogRoot } from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype({
  name: 'duostrap-alert-dialog-root',
  setup() {
    // Semantic open owner only; the modal surface belongs to Content.
    asAlertDialogRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
