import { definePrototype } from '@proto.ui/core';
import {
  asAlertDialogRoot,
  type AlertDialogRootProps,
  type AlertDialogRootExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype<AlertDialogRootProps, AlertDialogRootExposes>({
  name: 'duostrap-alert-dialog-root',
  modules: asAlertDialogRoot.modules,
  setup() {
    // Semantic open owner only; the modal surface belongs to Content.
    return asAlertDialogRoot().render;
  },
});
