import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { INPUT_OTP_FAMILY } from './authoring';

export const asInputOtpSeparator: AsHook<void> = defineAsHook({
  name: 'as-input-otp-separator',
  setup(def) {
    def.anatomy.claim(INPUT_OTP_FAMILY, { role: 'separator' });
    asAccessible().tree({ hidden: true });
  },
});

const inputOtpSeparator = definePrototype({
  name: 'base-input-otp-separator',
  setup() {
    asInputOtpSeparator();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default inputOtpSeparator;
