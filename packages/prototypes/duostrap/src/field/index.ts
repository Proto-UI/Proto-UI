import type { Prototype } from '@proto.ui/core';
import type {
  FieldDescriptionExposes,
  FieldDescriptionProps,
} from '@proto.ui/prototypes-base/field';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as duostrapFieldRoot } from './root.proto';
export { default as fieldLabel, default as duostrapFieldLabel } from './label.proto';
export { default as fieldControl, default as duostrapFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as duostrapFieldDescription };
export { default as fieldError, default as duostrapFieldError } from './error.proto';
export { default as fieldValidity, default as duostrapFieldValidity } from './validity.proto';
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
