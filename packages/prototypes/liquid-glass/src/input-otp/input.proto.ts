import { LIQUID_GLASS_INPUT_OTP_VISUAL, OTP_FIELD } from './visual';
import { ROW_FIELD, FIELD_DISABLED } from '../content-surface';
import { setupFieldPaint04 } from '../field/paint04';
import type { Prototype } from '@proto.ui/core/authoring';
import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp/input/proto';

const prototype = definePrototype({
  name: 'liquid-glass-input-otp-input',
  setup(def) {
    const state = asInputOtpInput();
    const visual = def.context.consumeOptional(LIQUID_GLASS_INPUT_OTP_VISUAL);
    const field = def.context.consumeOptional(OTP_FIELD);
    const invalid = def.derive('liquidGlassOtpInputInvalid', (r) => {
      const v = r.get(visual);
      const f = r.get(field);
      return (v.kind === 'some' && v.value.invalid) || (f.kind === 'some' && f.value.invalid);
    });
    setupFieldPaint04(
      def,
      state.focusVisible,
      state.disabled,
      invalid,
      'block min-h-12 w-full min-w-0 flex-1 font-sans tabular-nums',
      '',
      ROW_FIELD,
      FIELD_DISABLED,
      false
    );
    return (r) => r.nativeControl();
  },
});

export default prototype as Prototype<InputOtpInputProps, InputOtpInputExposes>;
