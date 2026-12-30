import { projectBase } from '../field/base-projection';
import type { InputOtpInputExposes, InputOtpInputProps } from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp';
import { OTP_INPUT_STYLE, useOtpInputStyles, useOtpVisual } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-input',
  setup(def) {
    const inherited = asInputOtpInput();
    def.rule({ when: () => true, style: OTP_INPUT_STYLE });
    useOtpInputStyles(inherited.stateHandles!, useOtpVisual('input').stateHandles!.invalid);
    return () => null;
  },
});

export default projectBase<InputOtpInputProps, InputOtpInputExposes>(prototype, asInputOtpInput.modules);
