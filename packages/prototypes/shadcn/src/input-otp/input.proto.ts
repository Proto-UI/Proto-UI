import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpInput } from '@proto.ui/prototypes-base/input-otp/input/proto';
import { setupInputVisual04 } from '../input/visual04';
import { INPUT_OTP_INVALID, setupCodeInputVisual } from './visual';

/** Visible Base OTP editor borrowing pinned Input paint, not input-otp's hidden-input DOM. */
export default definePrototype({
  name: 'shadcn-input-otp-input',
  setup(def) {
    const state = asInputOtpInput();
    const shown = def.context.consumeOptional(INPUT_OTP_INVALID);
    const invalid = def.derive<boolean>('codeInvalid', (read) => {
      const value = read.get(shown);
      return value.kind === 'some' && value.value;
    });
    setupInputVisual04(def, state, { kind: 'some', value: invalid }, true);
    setupCodeInputVisual(def);
    return (r) => r.nativeControl();
  },
});
