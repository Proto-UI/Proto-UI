import { definePrototype } from '@proto.ui/core';
import {
  asAlertDialogRoot,
  type AlertDialogRootProps,
  type AlertDialogRootExposes,
} from '@proto.ui/prototypes-base/alert-dialog';

export default definePrototype<AlertDialogRootProps, AlertDialogRootExposes>({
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
  name: 'duostrap-alert-dialog-root',
  modules: asAlertDialogRoot.modules,
  setup() {
    // Semantic open owner only; the modal surface belongs to Content.
    return asAlertDialogRoot().render;
  },
});
