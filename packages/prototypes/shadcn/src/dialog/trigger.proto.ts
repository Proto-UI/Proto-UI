import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const dialogTrigger = definePrototype({
  name: 'shadcn-dialog-trigger',
  setup(def) {
    // P-SHADCN-DIALOG-TRIGGER-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-TRIGGER-CURRENT-BASE-DEVIATIONS
    // P-SHADCN-DIALOG-TRIGGER-UNSTYLED-SURFACE
    asDialogTrigger();
    setupShadcnStyleScope04(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

/** P-SHADCN-DIALOG-TRIGGER-DIRECT-ENTRY and P-SHADCN-DIALOG-TRIGGER-UNSTYLED-SURFACE. */

export default dialogTrigger;
