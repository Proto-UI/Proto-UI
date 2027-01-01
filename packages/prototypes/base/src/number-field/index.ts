import type { AsHookCaller, Prototype } from '@proto.ui/core';
import rootProto, { asNumberFieldRoot as rootHook } from './root.proto';
import inputProto, { asNumberFieldInput as inputHook } from './input.proto';
import controlProto, { asNumberFieldControl as controlHook } from './control.proto';
import numberFieldIncrementProto, {
  asNumberFieldIncrement as asNumberFieldIncrementProto,
} from './increment.proto';
import numberFieldDecrementProto, {
  asNumberFieldDecrement as asNumberFieldDecrementProto,
} from './decrement.proto';
import numberFieldLabelProto, {
  asNumberFieldLabel as asNumberFieldLabelProto,
} from './label.proto';
import type {
  NumberFieldControlAsHookContract,
  NumberFieldControlExposes,
  NumberFieldInputAsHookContract,
  NumberFieldInputExposes,
  NumberFieldLabelExposes,
  NumberFieldPartProps,
  NumberFieldRootAsHookContract,
  NumberFieldRootExposes,
  NumberFieldRootProps,
  NumberFieldStepAsHookContract,
  NumberFieldStepExposes,
} from './types';
export * from './types';
export * from './shared';
export const numberFieldRoot = rootProto as unknown as Prototype<
  NumberFieldRootProps,
  NumberFieldRootExposes
>;
export const asNumberFieldRoot = rootHook as unknown as AsHookCaller<
  NumberFieldRootProps,
  NumberFieldRootExposes,
  NumberFieldRootAsHookContract
>;
export const numberFieldInput = inputProto as unknown as Prototype<
  NumberFieldPartProps,
  NumberFieldInputExposes
>;
export const asNumberFieldInput = inputHook as unknown as AsHookCaller<
  NumberFieldPartProps,
  NumberFieldInputExposes,
  NumberFieldInputAsHookContract
>;
export const numberFieldControl = controlProto as unknown as Prototype<
  NumberFieldPartProps,
  NumberFieldControlExposes
>;
export const asNumberFieldControl = controlHook as unknown as AsHookCaller<
  NumberFieldPartProps,
  NumberFieldControlExposes,
  NumberFieldControlAsHookContract
>;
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
export const asNumberFieldLabel: AsHookCaller<NumberFieldPartProps, NumberFieldLabelExposes> =
  asNumberFieldLabelProto as unknown as AsHookCaller<NumberFieldPartProps, NumberFieldLabelExposes>;
export const numberFieldLabel: Prototype<NumberFieldPartProps, NumberFieldLabelExposes> =
  numberFieldLabelProto as Prototype<NumberFieldPartProps, NumberFieldLabelExposes>;
