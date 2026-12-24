import type { AsHookCaller, Prototype } from '@proto.ui/core';
import inputOtpSeparatorProto, {
  asInputOtpSeparator as asInputOtpSeparatorProto,
} from './separator.proto';
import type { InputOtpSeparatorExposes } from './types';

export * from './types';
export * from './shared';
export { default as inputOtpRoot, asInputOtpRoot } from './root.proto';
export { default as inputOtpInput, asInputOtpInput } from './input.proto';
export { default as inputOtpSlot, asInputOtpSlot } from './slot.proto';
export const asInputOtpSeparator: AsHookCaller<{}, InputOtpSeparatorExposes> =
  asInputOtpSeparatorProto as unknown as AsHookCaller<{}, InputOtpSeparatorExposes>;
export const inputOtpSeparator: Prototype<{}, InputOtpSeparatorExposes> =
  inputOtpSeparatorProto as Prototype<{}, InputOtpSeparatorExposes>;
export { default as inputOtpControl, asInputOtpControl } from './control.proto';
