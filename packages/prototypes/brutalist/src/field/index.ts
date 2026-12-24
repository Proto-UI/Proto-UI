import type { Prototype } from '@proto.ui/core';
import type {
  FieldDescriptionExposes,
  FieldDescriptionProps,
} from '@proto.ui/prototypes-base/field';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as brutalistFieldRoot } from './root.proto';
export { default as fieldLabel, default as brutalistFieldLabel } from './label.proto';
export { default as fieldControl, default as brutalistFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as brutalistFieldDescription };
export { default as fieldError, default as brutalistFieldError } from './error.proto';
export { default as fieldValidity, default as brutalistFieldValidity } from './validity.proto';
export { default as fieldTextarea, default as brutalistFieldTextarea } from './textarea.proto';
export type {
  FieldRootProps,
  FieldRootExposes,
  FieldLabelProps,
  FieldLabelExposes,
  FieldControlProps,
  FieldControlExposes,
  FieldDescriptionProps,
  FieldDescriptionExposes,
  FieldErrorProps,
  FieldErrorExposes,
  FieldValidityProps,
  FieldValidityExposes,
  FieldTextareaProps,
  FieldTextareaExposes,
} from '@proto.ui/prototypes-base/field';

export { default as fieldCheckbox, default as brutalistFieldCheckbox } from './checkbox.proto';
export type { BrutalistFieldCheckboxProps, BrutalistFieldCheckboxExposes } from './checkbox.proto';
export {
  default as fieldRadioGroup,
  default as brutalistFieldRadioGroup,
} from './radio-group.proto';
export type {
  BrutalistFieldRadioGroupProps,
  BrutalistFieldRadioGroupExposes,
} from './radio-group.proto';

export { default as fieldSwitch, default as brutalistFieldSwitch } from './switch.proto';
export type { BrutalistFieldSwitchProps, BrutalistFieldSwitchExposes } from './switch.proto';
