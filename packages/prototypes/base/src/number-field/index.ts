import type { AsHookCaller, Prototype } from '@proto.ui/core';
import numberFieldIncrementProto, {
  asNumberFieldIncrement as asNumberFieldIncrementProto,
} from './increment.proto';
import numberFieldDecrementProto, {
  asNumberFieldDecrement as asNumberFieldDecrementProto,
} from './decrement.proto';
import type {
  NumberFieldPartProps,
  NumberFieldStepAsHookContract,
  NumberFieldStepExposes,
} from './types';
export * from './types';
export * from './shared';
export { default as numberFieldRoot, asNumberFieldRoot } from './root.proto';
export { default as numberFieldInput, asNumberFieldInput } from './input.proto';
export const asNumberFieldIncrement: AsHookCaller<
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldStepAsHookContract
> = asNumberFieldIncrementProto as unknown as AsHookCaller<
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldStepAsHookContract
>;
export const numberFieldIncrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export const asNumberFieldDecrement: AsHookCaller<
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldStepAsHookContract
> = asNumberFieldDecrementProto as unknown as AsHookCaller<
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldStepAsHookContract
>;
export const numberFieldDecrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export { default as numberFieldLabel, asNumberFieldLabel } from './label.proto';
export { default as numberFieldControl, asNumberFieldControl } from './control.proto';
