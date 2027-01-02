import type { Prototype } from '@proto.ui/core';
import type {
  InputOtpControlExposes,
  InputOtpInputExposes,
  InputOtpRootExposes,
  InputOtpSlotExposes,
  InputOtpInputProps,
  InputOtpSeparatorExposes,
} from '@proto.ui/prototypes-base/input-otp';
import inputOtpControlProto from './control.proto';
import inputOtpSeparatorProto from './separator.proto';

import rootProto from './root.proto';
import inputProto from './input.proto';
import slotProto from './slot.proto';
import type { DuostrapInputOtpRootProps, DuostrapInputOtpSlotProps } from './visual';

export const inputOtpRoot = rootProto as Prototype<DuostrapInputOtpRootProps, InputOtpRootExposes>;
export const inputOtpInput = inputProto as Prototype<InputOtpInputProps, InputOtpInputExposes>;
export const inputOtpSlot = slotProto as Prototype<DuostrapInputOtpSlotProps, InputOtpSlotExposes>;
export const inputOtpSeparator: Prototype<{}, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<{}, InputOtpSeparatorExposes>;
export type * from '@proto.ui/prototypes-base/input-otp';
export const inputOtpControl = inputOtpControlProto as Prototype<
  InputOtpInputProps,
  InputOtpControlExposes
>;
export type { DuostrapInputOtpRootProps, DuostrapInputOtpSlotProps } from './visual';
