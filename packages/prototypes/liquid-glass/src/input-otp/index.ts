import type { Prototype } from '@proto.ui/core';
import type { InputOtpSeparatorExposes } from '@proto.ui/prototypes-base/input-otp';
import inputOtpSeparatorProto from './separator.proto';

export { default as inputOtpRoot } from './root.proto';
export { default as inputOtpInput } from './input.proto';
export { default as inputOtpSlot } from './slot.proto';
export const inputOtpSeparator: Prototype<{}, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<{}, InputOtpSeparatorExposes>;
export type * from '@proto.ui/prototypes-base/input-otp';
export { default as inputOtpControl } from './control.proto';
export type { LiquidGlassInputOtpRootProps, LiquidGlassInputOtpSlotProps } from './visual';
