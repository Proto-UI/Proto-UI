import { definePrototype } from '@proto.ui/core';
import { setupGlassCommand } from '../glass-command';
import {
  asComboboxTrigger,
  type ComboboxTriggerProps as BaseComboboxTriggerProps,
  type ComboboxTriggerExposes,
} from '@proto.ui/prototypes-base/combobox';

export type ComboboxTriggerProps = BaseComboboxTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<ComboboxTriggerProps, ComboboxTriggerExposes>({
  name: 'liquid-glass-combobox-trigger',
  modules: asComboboxTrigger.modules,
  setup(def) {
    const behavior = asComboboxTrigger();
    const disabled = behavior.getState!('disabled')!;
    setupGlassCommand(
      def,
      {
        disabled,
        focusVisible: behavior.getState!('focusVisible')!,
      },
      'prominence'
    );
    return behavior.render;
  },
});
