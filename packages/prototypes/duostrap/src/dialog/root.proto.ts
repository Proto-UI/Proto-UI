import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog';

export default definePrototype({
  name: 'duostrap-dialog-root',
  setup(def) {
    asDialogRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
