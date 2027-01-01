import type { Prototype } from '@proto.ui/core';
import numberFieldRootProto from './root.proto';
import numberFieldLabelProto from './label.proto';
import numberFieldInputProto from './input.proto';
import numberFieldControlProto from './control.proto';
import numberFieldIncrementProto from './increment.proto';
import numberFieldDecrementProto from './decrement.proto';
import type {
  NumberFieldPartProps,
  NumberFieldStepExposes,
  NumberFieldRootProps,
  NumberFieldRootExposes,
  NumberFieldLabelExposes,
  NumberFieldInputExposes,
  NumberFieldControlExposes,
} from '@proto.ui/prototypes-base/number-field';
export const numberFieldRoot = numberFieldRootProto as unknown as Prototype<
  NumberFieldRootProps,
  NumberFieldRootExposes
>;
export const numberFieldLabel = numberFieldLabelProto as Prototype<
  NumberFieldPartProps,
  NumberFieldLabelExposes
>;
export const numberFieldInput = numberFieldInputProto as Prototype<
  NumberFieldPartProps,
  NumberFieldInputExposes
>;
export const numberFieldIncrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export const numberFieldDecrement: Prototype<NumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<NumberFieldPartProps, NumberFieldStepExposes>;
export type * from '@proto.ui/prototypes-base/number-field';
export const numberFieldControl = numberFieldControlProto as Prototype<
  NumberFieldPartProps,
  NumberFieldControlExposes
>;
