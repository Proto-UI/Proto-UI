import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp/control/proto';

import { paintCodeEditor } from './visual';

// Painting the Base editor must not introduce a second OTP value, Field reporter or input.
export default definePrototype({
  name: 'duostrap-input-otp-control',
  setup(def) {
    const { disabled, readOnly, focusVisible, invalid } = asInputOtpControl();
    paintCodeEditor(def, disabled, readOnly, focusVisible, focusVisible, invalid);
    return (r) => r.nativeControl();
  },
});
