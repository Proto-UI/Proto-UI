import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

/** P-SHADCN-DIALOG-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-COMPATIBILITY-SUBSET. */
const dialogRoot = definePrototype({
  name: 'shadcn-dialog-root',
  setup(def) {
    // P-SHADCN-DIALOG-BASE-INHERITANCE, P-SHADCN-DIALOG-CURRENT-BASE-DEVIATIONS
    asDialogRoot();
    setupShadcnStyleScope04(def);
    // P-SHADCN-DIALOG-CURRENT-VISUAL-SURFACE
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogRoot;
