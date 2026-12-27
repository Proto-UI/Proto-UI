import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp';
import { fieldsetRow, setupFieldPaint } from '../field-paint';

export default definePrototype<InputOtpInputProps, InputOtpControlExposes>({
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
  name: 'liquid-glass-input-otp-control',
  modules: asInputOtpControl.modules,
  setup(def) {
    const inherited = asInputOtpControl();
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
