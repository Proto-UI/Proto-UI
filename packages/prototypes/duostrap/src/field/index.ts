import fieldRootProto, { type DuostrapFieldRootProps } from './root.proto';
import fieldLabelProto from './label.proto';
import fieldErrorProto from './error.proto';
import fieldValidityProto from './validity.proto';
import fieldControlProto from './control.proto';
import fieldTextareaProto from './textarea.proto';
import fieldSwitchProto from './switch.proto';
import type {
  FieldRootExposes,
  FieldControlProps,
  FieldControlExposes,
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldSwitchProps,
  FieldSwitchExposes,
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
export const fieldControl = fieldControlProto as Prototype<FieldControlProps, FieldControlExposes>;
export { fieldControl as duostrapFieldControl };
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

export const fieldTextarea = fieldTextareaProto as Prototype<
  FieldTextareaProps,
  FieldTextareaExposes
>;
export { fieldTextarea as duostrapFieldTextarea };
export {
  default as fieldSelectTrigger,
  default as duostrapFieldSelectTrigger,
} from './select-trigger.proto';
export type {
  DuostrapFieldSelectTriggerProps,
  DuostrapFieldSelectTriggerExposes,
  DuostrapFieldSelectTriggerAsHookContract,
} from './select-trigger.proto';
export const fieldSwitch = fieldSwitchProto as Prototype<FieldSwitchProps, FieldSwitchExposes>;
export { fieldSwitch as duostrapFieldSwitch };
