import fieldRootProto, { type DuostrapFieldRootProps } from './root.proto';
import fieldLabelProto from './label.proto';
import fieldErrorProto from './error.proto';
import fieldValidityProto from './validity.proto';
import type {
  FieldRootExposes,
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

export const fieldRoot = fieldRootProto as Prototype<DuostrapFieldRootProps, FieldRootExposes>;
export { fieldRoot as duostrapFieldRoot };
export const fieldLabel: Prototype<FieldLabelProps, FieldLabelExposes> =
  fieldLabelProto as Prototype<FieldLabelProps, FieldLabelExposes>;
export { fieldLabel as duostrapFieldLabel };
export { default as fieldControl, default as duostrapFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as duostrapFieldDescription };
export const fieldError: Prototype<FieldErrorProps, FieldErrorExposes> =
  fieldErrorProto as Prototype<FieldErrorProps, FieldErrorExposes>;
export { fieldError as duostrapFieldError };
export const fieldValidity: Prototype<FieldValidityProps, FieldValidityExposes> =
  fieldValidityProto as Prototype<FieldValidityProps, FieldValidityExposes>;
export { fieldValidity as duostrapFieldValidity };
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
  FieldTextareaAsHookContract,
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
  FieldSelectTriggerAsHookContract,
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract,
} from '@proto.ui/prototypes-base/field';

export { default as fieldTextarea, default as duostrapFieldTextarea } from './textarea.proto';
export {
  default as fieldSelectTrigger,
  default as duostrapFieldSelectTrigger,
} from './select-trigger.proto';
export type {
  DuostrapFieldSelectTriggerProps,
  DuostrapFieldSelectTriggerExposes,
  DuostrapFieldSelectTriggerAsHookContract,
} from './select-trigger.proto';
export { default as fieldSwitch, default as duostrapFieldSwitch } from './switch.proto';
