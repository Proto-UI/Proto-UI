import type { ExposeMethod, ExposeState, Prototype } from '@proto.ui/core';
import fieldSwitchProto, { asFieldSwitch } from './switch.proto';
import type { FieldSwitchProps } from './switch.proto';
import type { SwitchRootExposes } from '../switch/types';

export type FieldSwitchExposes = SwitchRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
  resetValue: ExposeMethod<() => boolean>;
};

const fieldSwitch: Prototype<FieldSwitchProps, FieldSwitchExposes> = fieldSwitchProto as Prototype<
  FieldSwitchProps,
  FieldSwitchExposes
>;

export * from './types';
export { FIELD_FAMILY, FIELD_CONTEXT, FIELD_LABEL_PAIR } from './shared';
export { asFieldControl, asOptionalFieldControl } from './control-binding.proto';
export { default as fieldRoot, asFieldRoot } from './root.proto';
export { default as fieldControl, asFieldTextControl } from './control.proto';
export { default as fieldLabel, asFieldLabel } from './label.proto';
export { default as fieldDescription, asFieldDescription } from './description.proto';
export { default as fieldError, asFieldError } from './error.proto';
export { default as fieldValidity, asFieldValidity } from './validity.proto';

export { default as fieldTextarea, asFieldTextarea } from './textarea.proto';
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

export { fieldSwitch, asFieldSwitch };
export type { FieldSwitchProps, FieldSwitchAsHookContract } from './switch.proto';

export { default as fieldCheckbox, asFieldCheckbox } from './checkbox.proto';
export type {
  FieldCheckboxProps,
  FieldCheckboxExposes,
  FieldCheckboxAsHookContract,
} from './checkbox.proto';
export { default as fieldRadioGroup, asFieldRadioGroup } from './radio-group.proto';
export type {
  FieldRadioGroupProps,
  FieldRadioGroupExposes,
  FieldRadioGroupAsHookContract,
} from './radio-group.proto';
