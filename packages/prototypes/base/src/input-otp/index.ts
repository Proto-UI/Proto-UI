import type { AsHookCaller, Prototype, State } from '@proto.ui/core';
import inputOtpSeparatorProto, {
  asInputOtpSeparator as asInputOtpSeparatorProto,
} from './separator.proto';
import inputOtpSlotProto, { asInputOtpSlot as asInputOtpSlotProto } from './slot.proto';
import rootProto, { asInputOtpRoot as rootHook } from './root.proto';
import inputProto, { asInputOtpInput as inputHook } from './input.proto';
import controlProto, { asInputOtpControl as controlHook } from './control.proto';
import type {
  InputOtpControlAsHookContract,
  InputOtpControlExposes,
  InputOtpInputAsHookContract,
  InputOtpInputExposes,
  InputOtpInputProps,
  InputOtpRootAsHookContract,
  InputOtpRootExposes,
  InputOtpRootProps,
  InputOtpSeparatorExposes,
  InputOtpSlotExposes,
  InputOtpSlotProps,
} from './types';

export * from './types';
export * from './shared';
export const asInputOtpSlot: AsHookCaller<
  InputOtpSlotProps,
  InputOtpSlotExposes,
  { state: { character: State<string>; active: State<boolean>; filled: State<boolean> } }
> = asInputOtpSlotProto as unknown as AsHookCaller<
  InputOtpSlotProps,
  InputOtpSlotExposes,
  { state: { character: State<string>; active: State<boolean>; filled: State<boolean> } }
>;
export const inputOtpSlot: Prototype<InputOtpSlotProps, InputOtpSlotExposes> =
  inputOtpSlotProto as Prototype<InputOtpSlotProps, InputOtpSlotExposes>;
export const asInputOtpSeparator: AsHookCaller<{}, InputOtpSeparatorExposes> =
  asInputOtpSeparatorProto as unknown as AsHookCaller<{}, InputOtpSeparatorExposes>;
export const inputOtpSeparator: Prototype<{}, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<{}, InputOtpSeparatorExposes>;
export const inputOtpRoot = rootProto as unknown as Prototype<
  InputOtpRootProps,
  InputOtpRootExposes
>;
export const asInputOtpRoot = rootHook as unknown as AsHookCaller<
  InputOtpRootProps,
  InputOtpRootExposes,
  InputOtpRootAsHookContract
>;
export const inputOtpInput = inputProto as unknown as Prototype<
  InputOtpInputProps,
  InputOtpInputExposes
>;
export const asInputOtpInput = inputHook as unknown as AsHookCaller<
  InputOtpInputProps,
  InputOtpInputExposes,
  InputOtpInputAsHookContract
>;
export const inputOtpControl = controlProto as unknown as Prototype<
  InputOtpInputProps,
  InputOtpControlExposes
>;
export const asInputOtpControl = controlHook as unknown as AsHookCaller<
  InputOtpInputProps,
  InputOtpControlExposes,
  InputOtpControlAsHookContract
>;
