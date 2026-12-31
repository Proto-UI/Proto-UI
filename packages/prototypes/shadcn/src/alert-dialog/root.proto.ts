import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAlertDialogRoot } from '@proto.ui/prototypes-base/alert-dialog/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const alertDialogRoot = definePrototype({
  name: 'shadcn-alert-dialog-root',
  setup(def) {
    asAlertDialogRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default alertDialogRoot;
