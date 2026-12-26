import { definePrototype } from '@proto.ui/core';
import {
  asAlertDialogCancel,
  type AlertDialogCancelProps,
  type AlertDialogCancelExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import { setupPanelCommand } from '../glass-command';
import { asHeldDialogPart } from '../held-panel.proto';

export default definePrototype<AlertDialogCancelProps, AlertDialogCancelExposes>({
  name: 'liquid-glass-alert-dialog-cancel',
  modules: asAlertDialogCancel.modules,
  setup(def) {
    const behavior = asAlertDialogCancel();
    asHeldDialogPart();
    const state = behavior.getState!;
    setupPanelCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      { alert: true }
    );
    return behavior.render;
  },
});
