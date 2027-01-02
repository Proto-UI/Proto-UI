import type { Prototype } from '@proto.ui/core';
import type {
  InputOtpControlExposes,
  InputOtpInputProps,
  InputOtpSeparatorExposes,
} from '@proto.ui/prototypes-base/input-otp';
import inputOtpControlProto from './control.proto';
import inputOtpSeparatorProto from './separator.proto';

export { default as inputOtpRoot } from './root.proto';
export { default as inputOtpInput } from './input.proto';
export { default as inputOtpSlot } from './slot.proto';
export const inputOtpSeparator: Prototype<{}, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<{}, InputOtpSeparatorExposes>;
export type * from '@proto.ui/prototypes-base/input-otp';
export const inputOtpControl = inputOtpControlProto as Prototype<
  InputOtpInputProps,
  InputOtpControlExposes
>;
export type { DuostrapInputOtpRootProps, DuostrapInputOtpSlotProps } from './visual';
