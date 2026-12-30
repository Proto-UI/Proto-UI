import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asDialogRoot } from '@proto.ui/prototypes-base/dialog';
import type { ShadcnDialogRootExposes, ShadcnDialogRootProps } from './types';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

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
}) as Prototype<ShadcnDialogRootProps, ShadcnDialogRootExposes>;

/** P-SHADCN-DIALOG-DIRECT-ENTRY; parity is bounded by P-SHADCN-DIALOG-COMPATIBILITY-SUBSET. */

export default dialogRoot;
