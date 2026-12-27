import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';

const dialogClose = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-dialog-close',
  setup() {
    // P-BRUTALIST-DIALOG-CLOSE-BASE-INHERITANCE: inherit Base Dialog Close (close/disabled states) once.
    asDialogClose();
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-DIALOG-CLOSE-ENTRY: `brutalist-dialog-close` is the only public Dialog close entry in this slice. */

export default dialogClose;
