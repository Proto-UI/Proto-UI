import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupAlertDialogCommand, type AlertDialogCommand } from './command';

export const asAlertDialogCancel: AsHook<AlertDialogCommand> = defineAsHook<AlertDialogCommand>({
  name: 'as-alert-dialog-cancel',
  setup(def) {
    return setupAlertDialogCommand(def, 'cancel');
  },
});

const alertDialogCancel = definePrototype({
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
  name: 'base-alert-dialog-cancel',
  setup() {
    asAlertDialogCancel();
    return (r) => r.slot();
  },
});

export default alertDialogCancel;
