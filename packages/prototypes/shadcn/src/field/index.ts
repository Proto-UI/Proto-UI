import fieldLabelProto from './label.proto';
import fieldErrorProto from './error.proto';
import fieldValidityProto from './validity.proto';
import type {
  ShadcnFieldLabelProps,
  ShadcnFieldDescriptionProps,
  ShadcnFieldErrorProps,
  ShadcnFieldValidityProps,
} from './types';
import type {
  FieldLabelExposes,
  FieldDescriptionExposes,
  FieldErrorExposes,
  FieldValidityExposes,
} from '@proto.ui/prototypes-base/field';
import type { Prototype } from '@proto.ui/core';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as shadcnFieldRoot } from './root.proto';
export const fieldLabel: Prototype<ShadcnFieldLabelProps, FieldLabelExposes> =
  fieldLabelProto as Prototype<ShadcnFieldLabelProps, FieldLabelExposes>;
export { fieldLabel as shadcnFieldLabel };
export { default as fieldControl, default as shadcnFieldControl } from './control.proto';
export const fieldDescription: Prototype<ShadcnFieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<ShadcnFieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as shadcnFieldDescription };
export const fieldError: Prototype<ShadcnFieldErrorProps, FieldErrorExposes> =
  fieldErrorProto as Prototype<ShadcnFieldErrorProps, FieldErrorExposes>;
export { fieldError as shadcnFieldError };
export const fieldValidity: Prototype<ShadcnFieldValidityProps, FieldValidityExposes> =
  fieldValidityProto as Prototype<ShadcnFieldValidityProps, FieldValidityExposes>;
export { fieldValidity as shadcnFieldValidity };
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
} from '@proto.ui/prototypes-base/field';
export type {
  ShadcnFieldRootProps,
  ShadcnFieldControlProps,
  ShadcnFieldLabelProps,
  ShadcnFieldDescriptionProps,
  ShadcnFieldErrorProps,
  ShadcnFieldValidityProps,
} from './types';

export { default as fieldTextarea, default as shadcnFieldTextarea } from './textarea.proto';
export type { ShadcnFieldTextareaProps, ShadcnFieldTextareaExposes } from './textarea.proto';

export {
  default as fieldSelectTrigger,
  default as shadcnFieldSelectTrigger,
} from './select-trigger.proto';
export type {
  ShadcnFieldSelectTriggerProps,
  ShadcnFieldSelectTriggerExposes,
} from './select-trigger.proto';

export { default as fieldSwitch, default as shadcnFieldSwitch } from './switch.proto';
export type { ShadcnFieldSwitchProps, ShadcnFieldSwitchExposes } from './switch.proto';

export { default as fieldCheckbox, default as shadcnFieldCheckbox } from './checkbox.proto';
export type { ShadcnFieldCheckboxProps, ShadcnFieldCheckboxExposes } from './checkbox.proto';
export { default as fieldRadioGroup, default as shadcnFieldRadioGroup } from './radio-group.proto';
export type { ShadcnFieldRadioGroupProps, ShadcnFieldRadioGroupExposes } from './radio-group.proto';
