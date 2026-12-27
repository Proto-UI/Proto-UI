import { definePrototype } from '@proto.ui/core/authoring';
import { asDialogClose } from '@proto.ui/prototypes-base/dialog/authoring';
import { asHeldDialogPart } from '../held-panel.proto';
import { setupPanelCommand04 } from '../popover/command-paint';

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
    return (r) => r.slot();
  },
});

export default dialogClose;
