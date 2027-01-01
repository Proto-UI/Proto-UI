import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog/root/proto';

const dialogRoot = definePrototype({
  name: 'liquid-glass-dialog-root',
  setup(def) {
    asDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogRoot;
