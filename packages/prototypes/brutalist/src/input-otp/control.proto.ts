import { projectBase } from '../field/base-projection';
import type {
  InputOtpControlExposes,
  InputOtpInputProps,
} from '@proto.ui/prototypes-base/input-otp';
import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp';
import { OTP_INPUT_STYLE, useOtpInputStyles } from './visual';

const prototype = definePrototype({
  name: 'brutalist-input-otp-control',
  setup(def) {
    const inherited = asInputOtpControl();
    const binding = inherited.getAsHookHandle?.('as-field-control');
    def.rule({ when: () => true, style: OTP_INPUT_STYLE });
    useOtpInputStyles(inherited.stateHandles!, binding?.state.invalid);
    return () => null;
  },
});

export default projectBase<InputOtpInputProps, InputOtpControlExposes>(prototype, asInputOtpControl.modules);
