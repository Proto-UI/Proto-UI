import { createContextKey } from '@proto.ui/core/authoring';
import type { InputOtpRootProps, InputOtpSlotProps } from '@proto.ui/prototypes-base/input-otp';

export const LIQUID_GLASS_INPUT_OTP_VISUAL = createContextKey<{
  disabled: boolean;
  invalid: boolean;
}>('liquid-glass-input-otp-visual');

export type LiquidGlassInputOtpRootProps = InputOtpRootProps & {
  invalid?: boolean;
};

export type LiquidGlassInputOtpSlotProps = InputOtpSlotProps & {
  invalid?: boolean;
};

export { FIELD_CONTEXT as OTP_FIELD } from '@proto.ui/prototypes-base/field/root/proto';
