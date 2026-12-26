import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { asHeldDialogPart } from '../held-panel.proto';
import { setupPanelCommand04 } from '../popover/command-paint';

const dialogClose = definePrototype({
  name: 'liquid-glass-dialog-close',
  setup(def) {
    const command = asDialogClose();
    asHeldDialogPart();
    const props = def.props.define({
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent', 'destructive'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    setupPanelCommand04(def, command, props.prominence);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dialogClose;
