import fieldLabelProto, { asFieldLabel as asFieldLabelProto } from './label.proto';
import fieldErrorProto, { asFieldError as asFieldErrorProto } from './error.proto';
import fieldValidityProto, { asFieldValidity as asFieldValidityProto } from './validity.proto';
import type {
  FieldLabelExposes,
  FieldDescriptionExposes,
  FieldLabelProps,
  FieldLabelAsHookContract,
  FieldDescriptionProps,
  FieldErrorAsHookContract,
  FieldErrorExposes,
  FieldErrorProps,
  FieldValidityAsHookContract,
  FieldValidityExposes,
  FieldValidityProps,
} from './types';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import fieldDescriptionProto, {
  asFieldDescription as asFieldDescriptionProto,
} from './description.proto';

export * from './types';
export { FIELD_FAMILY, FIELD_CONTEXT, FIELD_LABEL_PAIR } from './shared';
export { asFieldControl, asOptionalFieldControl } from './control-binding.proto';
export { default as fieldRoot, asFieldRoot } from './root.proto';
import fieldControlProto, {
  asFieldTextControl as asFieldTextControlProto,
} from './control.proto';
import fieldTextareaProto, {
  asFieldTextarea as asFieldTextareaProto,
  type FieldTextareaProps,
  type FieldTextareaExposes,
  type FieldTextareaAsHookContract,
} from './textarea.proto';
import type {
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract,
} from './types';
export const asFieldTextControl: AsHookCaller<
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract
> = asFieldTextControlProto as unknown as AsHookCaller<
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract
>;
export const fieldControl: Prototype<FieldControlProps, FieldControlExposes> =
  fieldControlProto as unknown as Prototype<FieldControlProps, FieldControlExposes>;
export const fieldLabel: Prototype<FieldLabelProps, FieldLabelExposes> =
  fieldLabelProto as Prototype<FieldLabelProps, FieldLabelExposes>;
export const asFieldLabel: AsHookCaller<
  FieldLabelProps,
  FieldLabelExposes,
  FieldLabelAsHookContract
> = asFieldLabelProto as unknown as AsHookCaller<
  FieldLabelProps,
  FieldLabelExposes,
  FieldLabelAsHookContract
>;
export const asFieldDescription: AsHookCaller<FieldDescriptionProps, FieldDescriptionExposes> =
  asFieldDescriptionProto as unknown as AsHookCaller<
    FieldDescriptionProps,
    FieldDescriptionExposes
  >;
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export const asFieldError: AsHookCaller<
  FieldErrorProps,
  FieldErrorExposes,
  FieldErrorAsHookContract
> = asFieldErrorProto as unknown as AsHookCaller<
  FieldErrorProps,
  FieldErrorExposes,
  FieldErrorAsHookContract
>;
export const fieldError: Prototype<FieldErrorProps, FieldErrorExposes> =
  fieldErrorProto as Prototype<FieldErrorProps, FieldErrorExposes>;
export const asFieldValidity: AsHookCaller<
  FieldValidityProps,
  FieldValidityExposes,
  FieldValidityAsHookContract
> = asFieldValidityProto as unknown as AsHookCaller<
  FieldValidityProps,
  FieldValidityExposes,
  FieldValidityAsHookContract
>;
export const fieldValidity: Prototype<FieldValidityProps, FieldValidityExposes> =
  fieldValidityProto as Prototype<FieldValidityProps, FieldValidityExposes>;

export const asFieldTextarea: AsHookCaller<
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract
> = asFieldTextareaProto as unknown as AsHookCaller<
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract
>;
export const fieldTextarea: Prototype<FieldTextareaProps, FieldTextareaExposes> =
  fieldTextareaProto as unknown as Prototype<FieldTextareaProps, FieldTextareaExposes>;
export type {
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract,
} from './textarea.proto';

export { default as fieldSelectTrigger, asFieldSelectTrigger } from './select-trigger.proto';
export type {
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
  FieldSelectTriggerAsHookContract,
} from './select-trigger.proto';

export { default as fieldSwitch, asFieldSwitch } from './switch.proto';
export type {
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract,
} from './switch.proto';

export { default as fieldCheckbox, asFieldCheckbox } from './checkbox.proto';
export type {
  FieldCheckboxProps,
  FieldCheckboxExposes,
  FieldCheckboxAsHookContract,
} from './checkbox.proto';
import fieldRadioGroupProto, {
  asFieldRadioGroup as asFieldRadioGroupProto,
  type FieldRadioGroupAsHookContract,
  type FieldRadioGroupExposes,
  type FieldRadioGroupProps,
} from './radio-group.proto';
export const asFieldRadioGroup: AsHookCaller<
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract
> = asFieldRadioGroupProto as unknown as AsHookCaller<
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract
>;
export const fieldRadioGroup: Prototype<FieldRadioGroupProps, FieldRadioGroupExposes> =
  fieldRadioGroupProto as unknown as Prototype<FieldRadioGroupProps, FieldRadioGroupExposes>;
export type {
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract,
} from './radio-group.proto';
