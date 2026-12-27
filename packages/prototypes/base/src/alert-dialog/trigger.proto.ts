import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupAlertDialogCommand, type AlertDialogCommand } from './command';

export const asAlertDialogTrigger: AsHook<AlertDialogCommand> = defineAsHook<AlertDialogCommand>({
  name: 'as-alert-dialog-trigger',
  setup(def) {
    return setupAlertDialogCommand(def, 'trigger');
  },
});

const alertDialogTrigger = definePrototype({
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
  name: 'base-alert-dialog-trigger',
  setup() {
    asAlertDialogTrigger();
    return (r) => r.slot();
  },
});

export default alertDialogTrigger;
