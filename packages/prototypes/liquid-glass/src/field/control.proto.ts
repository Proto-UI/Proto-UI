import { definePrototype } from '@proto.ui/core';
import {
  asFieldTextControl,
  type FieldControlProps,
  type FieldControlExposes,
} from '@proto.ui/prototypes-base/field';
import { fieldsetRow, setupFieldPaint } from '../field-paint';

export default definePrototype<FieldControlProps, FieldControlExposes>({
  name: 'liquid-glass-field-control',
  modules: asFieldTextControl.modules,
  setup(def) {
    const inherited = asFieldTextControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    if (!binding) throw new Error('[field-control] Base Field binding handle required.');
    setupFieldPaint(
      def,
      {
        focus: state.focusVisible,
        disabled: state.disabled,
        invalid: binding.state.invalid,
        row: fieldsetRow(def),
      },
      'h-12 w-full min-w-0'
    );
    return inherited.render;
  },
});
