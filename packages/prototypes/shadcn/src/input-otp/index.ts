import type { Prototype } from '@proto.ui/core';
import type { InputOtpSeparatorExposes } from '@proto.ui/prototypes-base/input-otp';
import inputOtpSeparatorProto from './separator.proto';
import type { ShadcnInputOtpSeparatorProps } from './types';

export { default as inputOtpRoot } from './root.proto';
export { default as inputOtpInput } from './input.proto';
export { default as inputOtpSlot } from './slot.proto';
export const inputOtpSeparator: Prototype<ShadcnInputOtpSeparatorProps, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<ShadcnInputOtpSeparatorProps, InputOtpSeparatorExposes>;
export type * from '@proto.ui/prototypes-base/input-otp';
export { default as inputOtpControl } from './control.proto';
export type {
  ShadcnInputOtpRootProps,
  ShadcnInputOtpInputProps,
  ShadcnInputOtpSlotProps,
  ShadcnInputOtpSeparatorProps,
} from './types';
