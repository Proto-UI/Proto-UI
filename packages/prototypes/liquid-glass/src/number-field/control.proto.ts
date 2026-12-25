import type {
  NumberFieldControlExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype } from '@proto.ui/core';
import { asNumberFieldControl } from '@proto.ui/prototypes-base/number-field';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
export default definePrototype<NumberFieldPartProps, NumberFieldControlExposes>({
  name: 'liquid-glass-number-field-control',
  modules: asNumberFieldControl.modules,
  setup(def) {
    const inherited = asNumberFieldControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    setupFieldPaint(
      def,
      {
        focus: state.focusVisible,
        disabled: state.disabled,
        invalid: binding?.state.invalid,
        row: fieldsetRow(def),
      },
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
    );
    return inherited.render;
  },
});
