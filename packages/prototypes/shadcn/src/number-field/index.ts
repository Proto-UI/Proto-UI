import type { Prototype } from '@proto.ui/core';
import numberFieldIncrementProto from './increment.proto';
import numberFieldDecrementProto from './decrement.proto';
import numberFieldLabelProto from './label.proto';
import numberFieldRootProto from './root.proto';
import numberFieldInputProto from './input.proto';
import numberFieldControlProto from './control.proto';
import type { ShadcnNumberFieldPartProps, ShadcnNumberFieldRootProps } from './types';
import type {
  NumberFieldControlExposes,
  NumberFieldInputExposes,
  NumberFieldLabelExposes,
  NumberFieldRootExposes,
  NumberFieldStepExposes,
} from '@proto.ui/prototypes-base/number-field';
export const numberFieldRoot = numberFieldRootProto as unknown as Prototype<
  ShadcnNumberFieldRootProps,
  NumberFieldRootExposes
>;
export const numberFieldLabel: Prototype<ShadcnNumberFieldPartProps, NumberFieldLabelExposes> =
  numberFieldLabelProto as Prototype<ShadcnNumberFieldPartProps, NumberFieldLabelExposes>;
export const numberFieldInput = numberFieldInputProto as unknown as Prototype<
  ShadcnNumberFieldPartProps,
  NumberFieldInputExposes
>;
export const numberFieldIncrement: Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes>;
export const numberFieldDecrement: Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes>;
export type * from '@proto.ui/prototypes-base/number-field';
export const numberFieldControl = numberFieldControlProto as unknown as Prototype<
  ShadcnNumberFieldPartProps,
  NumberFieldControlExposes
>;
export type { ShadcnNumberFieldRootProps, ShadcnNumberFieldPartProps } from './types';
