import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog';

const dialogRoot = definePrototype({
  name: 'brutalist-dialog-root',
  setup(def) {
    // P-BRUTALIST-DIALOG-BASE-INHERITANCE: inherit Base Dialog Root open ownership and request methods once.
    asDialogRoot();
    // P-BRUTALIST-DIALOG-VISUAL-GRAMMAR: relative inline-flex container surface (no borders/shadow itself).
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-DIALOG-ENTRY: `brutalist-dialog-root` is the only public Dialog root entry in this slice. */

export default dialogRoot;
