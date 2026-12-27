import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupDialogCommand, type DialogCommand } from './command';

// P-BASE-DIALOG-CLOSE-AUTHORING-ENTRIES
export const asDialogClose: AsHook<DialogCommand> = defineAsHook<DialogCommand>({
  name: 'as-dialog-close',
  setup(def) {
    return setupDialogCommand(def, 'close');
  },
});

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
  name: 'base-dialog-close',
  setup() {
    asDialogClose();
    return (r) => r.slot();
  },
});

export default dialogClose;
