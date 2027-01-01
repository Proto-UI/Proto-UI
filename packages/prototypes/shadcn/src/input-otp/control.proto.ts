import { definePrototype } from '@proto.ui/core/authoring';
import { asInputOtpControl } from '@proto.ui/prototypes-base/input-otp/control/proto';
import { setupInputVisual04 } from '../input/visual04';
import { setupCodeInputVisual } from './visual';

export default definePrototype({
  name: 'shadcn-input-otp-control',
  setup(def) {
    const state = asInputOtpControl();
    setupInputVisual04(def, state, { kind: 'some', value: state.invalid }, true);
    setupCodeInputVisual(def);
    return (r) => r.nativeControl();
  },
});
