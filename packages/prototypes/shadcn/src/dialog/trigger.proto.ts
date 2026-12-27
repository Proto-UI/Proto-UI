import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogTrigger } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const dialogTrigger = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-dialog-trigger',
  setup(def) {
    // P-SHADCN-DIALOG-TRIGGER-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-TRIGGER-CURRENT-BASE-DEVIATIONS
    // P-SHADCN-DIALOG-TRIGGER-UNSTYLED-SURFACE
    asDialogTrigger();
    setupShadcnStyleScope04(def);
    return (r) => r.slot();
  },
});

/** P-SHADCN-DIALOG-TRIGGER-DIRECT-ENTRY and P-SHADCN-DIALOG-TRIGGER-UNSTYLED-SURFACE. */

export default dialogTrigger;
