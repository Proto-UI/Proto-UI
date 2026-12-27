import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';

// An unstyled command owner, distinct from Bootstrap's .close icon. Authored
// content may use passive family Surface/Text appearance, never a second Button
// owner. CloseIcon owns icon paint; Base owns focus, input and the close request.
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
  name: 'duostrap-dialog-close',
  setup() {
    asDialogClose();
    return (r) => r.slot();
  },
});

export default dialogClose;
