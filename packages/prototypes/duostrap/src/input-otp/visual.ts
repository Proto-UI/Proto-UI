import { createContextKey } from '@proto.ui/core';
import type { InputOtpRootProps, InputOtpSlotProps } from '@proto.ui/prototypes-base/input-otp';

export const DUOSTRAP_INPUT_OTP_VISUAL = createContextKey<{
  disabled: boolean;
  invalid: boolean;
}>('duostrap-input-otp-visual');

export type DuostrapInputOtpRootProps = InputOtpRootProps & {
  invalid?: boolean;
};

export type DuostrapInputOtpSlotProps = InputOtpSlotProps & {
  invalid?: boolean;
};
