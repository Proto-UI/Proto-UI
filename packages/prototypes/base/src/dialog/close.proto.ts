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
  name: 'base-dialog-close',
  setup() {
    asDialogClose();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogClose;
