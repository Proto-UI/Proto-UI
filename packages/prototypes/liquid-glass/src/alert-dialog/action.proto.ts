import { definePrototype } from '@proto.ui/core';
import {
  asAlertDialogAction,
  type AlertDialogActionExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import { setupPanelCommand } from '../glass-command';
import { asHeldDialogPart } from '../held-panel.proto';
import type { LiquidGlassAlertDialogActionProps } from './types';

export default definePrototype<LiquidGlassAlertDialogActionProps, AlertDialogActionExposes>({
  name: 'liquid-glass-alert-dialog-action',
  modules: asAlertDialogAction.modules,
  setup(def) {
    const behavior = asAlertDialogAction();
    asHeldDialogPart();
    const state = behavior.getState!;
    setupPanelCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      { prop: 'variant', roles: ['prominent', 'regular', 'destructive'], alert: true }
    );
    return behavior.render;
  },
});
