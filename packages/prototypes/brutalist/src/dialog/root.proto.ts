import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog/root/proto';

/** P-BRUTALIST-DIALOG-ENTRY: the only public Dialog root entry in this slice. */
const dialogRoot = definePrototype({
  name: 'brutalist-dialog-root',
  setup(def) {
    // P-BRUTALIST-DIALOG-BASE-INHERITANCE
    asDialogRoot();
    // P-BRUTALIST-DIALOG-VISUAL-GRAMMAR: a container without a border or shadow of its own.
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogRoot;
