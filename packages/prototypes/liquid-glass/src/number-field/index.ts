import type { Prototype } from '@proto.ui/core';
import numberFieldIncrementProto from './increment.proto';
import numberFieldDecrementProto from './decrement.proto';
import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
} from '@proto.ui/prototypes-base/number-field';
export { default as numberFieldRoot } from './root.proto';
export { default as numberFieldLabel } from './label.proto';
export { default as numberFieldInput } from './input.proto';
export const numberFieldIncrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export const numberFieldDecrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export type * from '@proto.ui/prototypes-base/number-field';
export { default as numberFieldControl } from './control.proto';
