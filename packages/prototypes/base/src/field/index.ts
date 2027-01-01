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
import type { AsHookCaller, AsHookResult, Prototype } from '@proto.ui/core';
import type { FieldControlBindingHandles } from './types';
import fieldDescriptionProto, {
  asFieldDescription as asFieldDescriptionProto,
} from './description.proto';

export * from './types';
export { FIELD_FAMILY, FIELD_CONTEXT, FIELD_LABEL_PAIR } from './shared';
export { asFieldControl, asOptionalFieldControl } from './control-binding.proto';
export { default as fieldRoot, asFieldRoot } from './root.proto';
import type {
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract,
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract,
} from './types';
import controlProto, { asFieldTextControl as textControlHook } from './control.proto';
export const fieldControl = controlProto as unknown as Prototype<
  FieldControlProps,
  FieldControlExposes
>;
export const asFieldTextControl = textControlHook as unknown as AsHookCaller<
  FieldControlProps,
  FieldControlExposes,
  FieldControlAsHookContract
>;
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

import textareaProto, { asFieldTextarea as textareaHook } from './textarea.proto';
export const fieldTextarea = textareaProto as unknown as Prototype<
  FieldTextareaProps,
  FieldTextareaExposes
>;
export const asFieldTextarea = textareaHook as unknown as AsHookCaller<
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract
>;
export type { FieldTextareaProps, FieldTextareaExposes, FieldTextareaAsHookContract };

import selectTriggerProto, {
  asFieldSelectTrigger as selectTriggerHook,
  type FieldSelectTriggerProps,
  type FieldSelectTriggerExposes,
  type FieldSelectTriggerAsHookContract,
} from './select-trigger.proto';
export const fieldSelectTrigger = selectTriggerProto as Prototype<
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes
>;
export const asFieldSelectTrigger = selectTriggerHook as unknown as AsHookCaller<
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
  FieldSelectTriggerAsHookContract,
  AsHookResult<FieldSelectTriggerProps, FieldSelectTriggerAsHookContract> & {
    invalid: FieldControlBindingHandles['state']['invalid'];
  }
>;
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
import radioGroupProto, { asFieldRadioGroup as radioGroupHook } from './radio-group.proto';
import type {
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract,
} from './types';
export const fieldRadioGroup = radioGroupProto as unknown as Prototype<
  FieldRadioGroupProps,
  FieldRadioGroupExposes
>;
export const asFieldRadioGroup = radioGroupHook as unknown as AsHookCaller<
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract
>;
export type { FieldRadioGroupProps, FieldRadioGroupExposes, FieldRadioGroupAsHookContract };
