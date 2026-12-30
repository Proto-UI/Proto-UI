import type { AsHookCaller, Prototype, State } from '@proto.ui/core';
import inputOtpSeparatorProto, {
  asInputOtpSeparator as asInputOtpSeparatorProto,
} from './separator.proto';
import inputOtpSlotProto, {
  asInputOtpSlot as asInputOtpSlotProto,
} from './slot.proto';
import type {
  InputOtpSeparatorExposes,
  InputOtpSlotExposes,
  InputOtpSlotProps,
} from './types';

export * from './types';
export * from './shared';
export { default as inputOtpRoot, asInputOtpRoot } from './root.proto';
export { default as inputOtpInput, asInputOtpInput } from './input.proto';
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
export { default as inputOtpControl, asInputOtpControl } from './control.proto';
