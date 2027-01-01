import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogRoot } from '@proto.ui/prototypes-base/alert-dialog/root/proto';

const alertDialogRoot = definePrototype({
  name: 'liquid-glass-alert-dialog-root',
  setup(def) {
    asAlertDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogRoot;
