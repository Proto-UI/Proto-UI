import { definePrototype } from '@proto.ui/core';
import {
  asDialogTrigger,
  type DialogTriggerProps,
  type DialogTriggerExposes,
} from '@proto.ui/prototypes-base/dialog';
import { setupGlassCommand } from '../glass-command';

export type LiquidGlassDialogTriggerProps = DialogTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes>({
  name: 'liquid-glass-dialog-trigger',
  setup(def) {
    const behavior = asDialogTrigger();
    const state = behavior.getState!;
    setupGlassCommand(
      def,
      {
        pressed: state('pressed')!,
        disabled: state('disabled')!,
        focusVisible: state('focusVisible')!,
      },
      'prominence'
    );
  },
});
