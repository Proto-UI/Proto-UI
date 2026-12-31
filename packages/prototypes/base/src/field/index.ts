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
  FieldRootProps,
  FieldRootExposes,
  FieldRootAsHookContract,
} from './types';
import type { AsHookCaller, AsHookResult, Prototype } from '@proto.ui/core';
import type { FieldControlBindingHandles } from './types';
import fieldDescriptionProto, {
  asFieldDescription as asFieldDescriptionProto,
} from './description.proto';

export * from './types';
export { FIELD_FAMILY, FIELD_CONTEXT, FIELD_LABEL_PAIR } from './shared';
export { asFieldControl, asOptionalFieldControl } from './control-binding.proto';
import fieldRootProto, { asFieldRoot as asFieldRootProto } from './root.proto';
export const asFieldRoot: AsHookCaller<FieldRootProps, FieldRootExposes, FieldRootAsHookContract> =
  asFieldRootProto as unknown as AsHookCaller<
    FieldRootProps,
    FieldRootExposes,
    FieldRootAsHookContract
  >;
export const fieldRoot: Prototype<FieldRootProps, FieldRootExposes> =
  fieldRootProto as unknown as Prototype<FieldRootProps, FieldRootExposes>;
import fieldControlProto, { asFieldTextControl as asFieldTextControlProto } from './control.proto';
import fieldTextareaProto, {
  asFieldTextarea as asFieldTextareaProto,
  type FieldTextareaProps,
  type FieldTextareaExposes,
  type FieldTextareaAsHookContract,
} from './textarea.proto';
import type { FieldControlProps, FieldControlExposes, FieldControlAsHookContract } from './types';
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

import fieldSwitchProto, { asFieldSwitch as asFieldSwitchProto } from './switch.proto';
import type {
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract,
} from './switch.proto';
export const asFieldSwitch: AsHookCaller<
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract
> = asFieldSwitchProto as unknown as AsHookCaller<
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract
>;
export const fieldSwitch: Prototype<FieldSwitchProps, FieldSwitchExposes> =
  fieldSwitchProto as unknown as Prototype<FieldSwitchProps, FieldSwitchExposes>;
export type {
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract,
} from './switch.proto';

import fieldCheckboxProto, { asFieldCheckbox as asFieldCheckboxProto } from './checkbox.proto';
import type {
  FieldCheckboxProps,
  FieldCheckboxExposes,
  FieldCheckboxAsHookContract,
} from './checkbox.proto';
export const asFieldCheckbox: AsHookCaller<
  FieldCheckboxProps,
  FieldCheckboxExposes,
  FieldCheckboxAsHookContract
> = asFieldCheckboxProto as unknown as AsHookCaller<
  FieldCheckboxProps,
  FieldCheckboxExposes,
  FieldCheckboxAsHookContract
>;
export const fieldCheckbox: Prototype<FieldCheckboxProps, FieldCheckboxExposes> =
  fieldCheckboxProto as unknown as Prototype<FieldCheckboxProps, FieldCheckboxExposes>;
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
