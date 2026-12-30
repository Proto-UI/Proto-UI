import { definePrototype, type Prototype, tw } from '@proto.ui/core/authoring';
import {
  asAlertDialogRoot,
  type AlertDialogRootProps,
  type AlertDialogRootExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

const alertDialogRoot = definePrototype({
  name: 'liquid-glass-alert-dialog-root',
  setup(def) {
    asAlertDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogRoot as Prototype<AlertDialogRootProps, AlertDialogRootExposes>;
