import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const dialogClose = definePrototype({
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
  name: 'shadcn-dialog-close',
  setup(def) {
    // P-SHADCN-DIALOG-CLOSE-BASE-INHERITANCE,
    // P-SHADCN-DIALOG-CLOSE-CURRENT-BASE-DEVIATIONS
    asDialogClose();
    setupShadcnStyleScope04(def);
    // P-SHADCN-DIALOG-CLOSE-UNSTYLED-SURFACE: consumers own layout bounds.
    return (r) => r.slot();
  },
});

/** P-SHADCN-DIALOG-CLOSE-DIRECT-ENTRY and P-SHADCN-DIALOG-CLOSE-STATE-DRIVEN-STYLES. */

export default dialogClose;
