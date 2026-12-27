import type {
  NumberFieldInputExposes,
  NumberFieldPartProps,
} from '@proto.ui/prototypes-base/number-field';
import { definePrototype } from '@proto.ui/core';
import { asNumberFieldInput } from '@proto.ui/prototypes-base/number-field';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
export default definePrototype<NumberFieldPartProps, NumberFieldInputExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'liquid-glass-number-field-input',
  modules: asNumberFieldInput.modules,
  setup(def) {
    const inherited = asNumberFieldInput();
    const state = inherited.stateHandles!;
    setupFieldPaint(
      def,
      { focus: state.focusVisible, disabled: state.disabled, row: fieldsetRow(def) },
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
    );
    return inherited.render;
  },
});
