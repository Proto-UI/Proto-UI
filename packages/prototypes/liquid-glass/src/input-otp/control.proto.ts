import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp';
import { fieldsetRow, setupFieldPaint } from '../field-paint';
import { projectBase, useBaseVisual } from '../field/base-projection';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-control',
  setup() {
    const inherited = asInputOtpControl();
    const state = inherited.stateHandles!;
    const binding = inherited.getAsHookHandle?.('as-field-control');
    useBaseVisual((base) => {
      setupFieldPaint(
        base,
        {
          focus: state.focusVisible,
          disabled: state.disabled,
          invalid: binding?.state.invalid,
          row: fieldsetRow(base),
        },
        'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums'
      );
    });
    // Base keeps the single host-owned physical editor.
    return () => null;
  },
});

export default projectBase<InputOtpInputProps, InputOtpControlExposes>(
  prototype,
  asInputOtpControl.modules
);
