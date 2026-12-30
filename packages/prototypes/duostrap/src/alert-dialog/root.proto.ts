import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asAlertDialogRoot,
  type AlertDialogRootProps,
  type AlertDialogRootExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype({
  name: 'duostrap-alert-dialog-root',
  setup() {
    // Semantic open owner only; the modal surface belongs to Content.
    asAlertDialogRoot();
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;
