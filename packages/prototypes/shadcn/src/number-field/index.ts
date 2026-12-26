import type { Prototype } from '@proto.ui/core';
import numberFieldIncrementProto from './increment.proto';
import numberFieldDecrementProto from './decrement.proto';
import type { ShadcnNumberFieldPartProps } from './types';
import type { NumberFieldStepExposes } from '@proto.ui/prototypes-base/number-field';
export { default as numberFieldRoot } from './root.proto';
export { default as numberFieldLabel } from './label.proto';
export { default as numberFieldInput } from './input.proto';
export const numberFieldIncrement: Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldIncrementProto as Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes>;
export const numberFieldDecrement: Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes> =
  numberFieldDecrementProto as Prototype<ShadcnNumberFieldPartProps, NumberFieldStepExposes>;
export type * from '@proto.ui/prototypes-base/number-field';
export { default as numberFieldControl } from './control.proto';
export type { ShadcnNumberFieldRootProps, ShadcnNumberFieldPartProps } from './types';
