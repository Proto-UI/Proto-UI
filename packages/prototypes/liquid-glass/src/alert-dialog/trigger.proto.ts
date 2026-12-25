import { definePrototype } from '@proto.ui/core';
import {
  asAlertDialogTrigger,
  type AlertDialogTriggerExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import { setupGlassCommand } from '../glass-command';
import type { LiquidGlassAlertDialogTriggerProps } from './types';

export default definePrototype<LiquidGlassAlertDialogTriggerProps, AlertDialogTriggerExposes>({
  name: 'liquid-glass-alert-dialog-trigger',
  modules: asAlertDialogTrigger.modules,
  setup(def) {
    const behavior = asAlertDialogTrigger();
    const state = behavior.getState!;
    setupGlassCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      'variant',
      ['regular', 'prominent', 'destructive']
    );
    return behavior.render;
  },
});
