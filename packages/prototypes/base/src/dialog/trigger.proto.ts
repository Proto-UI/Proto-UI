import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupDialogCommand, type DialogCommand } from './command';

// P-BASE-DIALOG-TRIGGER-AUTHORING-ENTRIES
export const asDialogTrigger: AsHook<DialogCommand> = defineAsHook<DialogCommand>({
  name: 'as-dialog-trigger',
  setup(def) {
    return setupDialogCommand(def, 'trigger');
  },
});

const dialogTrigger = definePrototype({
  name: 'base-dialog-trigger',
  setup() {
    asDialogTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogTrigger;
