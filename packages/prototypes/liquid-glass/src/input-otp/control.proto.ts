import { ROW_FIELD, FIELD_DISABLED } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import type { Prototype } from '@proto.ui/core/authoring';
import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp/control/proto';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-control',
  setup(def) {
    const state = asInputOtpControl();
    setupFieldPaint04(
      def,
      state.focusVisible,
      state.disabled,
      state.invalid,
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums',
      '',
      ROW_FIELD,
      FIELD_DISABLED,
      true
    );
    return (r) => r.nativeControl();
  },
});

export default prototype as Prototype<InputOtpInputProps, InputOtpControlExposes>;
