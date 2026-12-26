import { definePrototype } from '@proto.ui/core';
import {
  asDialogClose,
  type DialogCloseProps,
  type DialogCloseExposes,
} from '@proto.ui/prototypes-base/dialog';
import { setupPanelCommand } from '../glass-command';
import { asHeldDialogPart } from '../held-panel.proto';

export type LiquidGlassDialogCloseProps = DialogCloseProps & {
  prominence?: 'regular' | 'prominent' | 'destructive';
};

export default definePrototype<LiquidGlassDialogCloseProps, DialogCloseExposes>({
  name: 'liquid-glass-dialog-close',
  setup(def) {
    const behavior = asDialogClose();
    asHeldDialogPart();
    const state = behavior.getState!;
    setupPanelCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      { prop: 'prominence', roles: ['regular', 'prominent', 'destructive'] }
    );
  },
});
