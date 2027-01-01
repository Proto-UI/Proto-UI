import type { Prototype } from '@proto.ui/core';
import numberFieldIncrementProto from './increment.proto';
import numberFieldDecrementProto from './decrement.proto';
import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldLabelExposes,
  NumberFieldInputExposes,
  NumberFieldControlExposes,
  NumberFieldRootProps,
  NumberFieldRootExposes,
} from '@proto.ui/prototypes-base/number-field';
import numberFieldRootProto from './root.proto';
export const numberFieldRoot = numberFieldRootProto as Prototype<
  NumberFieldRootProps,
  NumberFieldRootExposes
>;
import numberFieldLabelProto from './label.proto';
export const numberFieldLabel = numberFieldLabelProto as Prototype<
  NumberFieldPartProps,
  NumberFieldLabelExposes
>;
import numberFieldInputProto from './input.proto';
export const numberFieldInput = numberFieldInputProto as Prototype<
  NumberFieldPartProps,
  NumberFieldInputExposes
>;
export const numberFieldIncrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export const numberFieldDecrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export type * from '@proto.ui/prototypes-base/number-field';
import numberFieldControlProto from './control.proto';
export const numberFieldControl = numberFieldControlProto as Prototype<
  NumberFieldPartProps,
  NumberFieldControlExposes
>;
