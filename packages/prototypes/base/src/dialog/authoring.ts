import { defineAsHook, type AsHook } from '@proto.ui/core/authoring';
import { setupDialogCommand, type DialogCommand } from './command';

export { DIALOG_CONTEXT, DIALOG_FAMILY, type DialogFamily } from './command';

// P-BASE-DIALOG-TRIGGER-AUTHORING-ENTRIES
export const asDialogTrigger: AsHook<DialogCommand> = defineAsHook<DialogCommand>({
  name: 'as-dialog-trigger',
  setup(def) {
    return setupDialogCommand(def, 'trigger');
  },
});

// P-BASE-DIALOG-CLOSE-AUTHORING-ENTRIES
export const asDialogClose: AsHook<DialogCommand> = defineAsHook<DialogCommand>({
  name: 'as-dialog-close',
  setup(def) {
    return setupDialogCommand(def, 'close');
  },
});
