import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp/input/proto';
import { paintCodeEditor, setupCodeInvalid } from './visual';

export default definePrototype({
  name: 'duostrap-input-otp-input',
  setup(def) {
    const { disabled, readOnly, focused, focusVisible } = asInputOtpInput();
    const invalid = setupCodeInvalid(def);
    paintCodeEditor(def, disabled, readOnly, focused, focusVisible, invalid);
    return (r) => r.nativeControl();
  },
});
