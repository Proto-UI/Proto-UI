import fieldLabelProto from './label.proto';
import fieldErrorProto from './error.proto';
import fieldValidityProto from './validity.proto';
import type {
  FieldLabelExposes,
  FieldDescriptionExposes,
  FieldLabelProps,
  FieldDescriptionProps,
  FieldErrorExposes,
  FieldErrorProps,
  FieldValidityExposes,
  FieldValidityProps,
} from '@proto.ui/prototypes-base/field';
import type { Prototype } from '@proto.ui/core';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as brutalistFieldRoot } from './root.proto';
export const fieldLabel: Prototype<FieldLabelProps, FieldLabelExposes> =
  fieldLabelProto as Prototype<FieldLabelProps, FieldLabelExposes>;
export { fieldLabel as brutalistFieldLabel };
export { default as fieldControl, default as brutalistFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as brutalistFieldDescription };
export const fieldError: Prototype<FieldErrorProps, FieldErrorExposes> =
  fieldErrorProto as Prototype<FieldErrorProps, FieldErrorExposes>;
export { fieldError as brutalistFieldError };
export const fieldValidity: Prototype<FieldValidityProps, FieldValidityExposes> =
  fieldValidityProto as Prototype<FieldValidityProps, FieldValidityExposes>;
export { fieldValidity as brutalistFieldValidity };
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
