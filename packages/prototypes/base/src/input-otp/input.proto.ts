import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupInputOtpEditor } from './editor';

export const asInputOtpInput = defineAsHook({
  name: 'as-input-otp-input',
  setup: (def) => setupInputOtpEditor(def),
  projectHandle: (captured) => ({ ...captured, render: () => null }) as never,
});

export default definePrototype({
  name: 'base-input-otp-input',
  setup() {
    asInputOtpInput();
    return (r) => r.nativeControl();
  },
});
