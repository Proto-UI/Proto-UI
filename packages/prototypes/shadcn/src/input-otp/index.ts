import type { Prototype } from '@proto.ui/core';
import type {
  InputOtpControlExposes,
  InputOtpInputExposes,
  InputOtpRootExposes,
  InputOtpSeparatorExposes,
  InputOtpSlotExposes,
} from '@proto.ui/prototypes-base/input-otp';
import inputOtpControlProto from './control.proto';
import inputOtpInputProto from './input.proto';
import inputOtpRootProto from './root.proto';
import inputOtpSlotProto from './slot.proto';
import inputOtpSeparatorProto from './separator.proto';
import type {
  ShadcnInputOtpInputProps,
  ShadcnInputOtpRootProps,
  ShadcnInputOtpSeparatorProps,
  ShadcnInputOtpSlotProps,
} from './types';

export const inputOtpRoot = inputOtpRootProto as unknown as Prototype<
  ShadcnInputOtpRootProps,
  InputOtpRootExposes
>;
export const inputOtpInput = inputOtpInputProto as unknown as Prototype<
  ShadcnInputOtpInputProps,
  InputOtpInputExposes
>;
export const inputOtpSlot = inputOtpSlotProto as unknown as Prototype<
  ShadcnInputOtpSlotProps,
  InputOtpSlotExposes
>;
export const inputOtpControl = inputOtpControlProto as unknown as Prototype<
  ShadcnInputOtpInputProps,
  InputOtpControlExposes
>;
export const inputOtpSeparator: Prototype<ShadcnInputOtpSeparatorProps, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<ShadcnInputOtpSeparatorProps, InputOtpSeparatorExposes>;
export type * from '@proto.ui/prototypes-base/input-otp';
export type {
  ShadcnInputOtpRootProps,
  ShadcnInputOtpInputProps,
  ShadcnInputOtpSlotProps,
  ShadcnInputOtpSeparatorProps,
} from './types';
