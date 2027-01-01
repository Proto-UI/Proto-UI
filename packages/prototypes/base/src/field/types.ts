import type {
  InputChangeDetail,
  InputCompositionDetail,
  InputValueChangeDetail,
} from '../input/types';
import type {
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootProps,
} from '../textarea/types';
import type {
  RadioGroupRootAsHookContract,
  RadioGroupRootExposes,
  RadioGroupRootProps,
} from '../radio-group/types';
import type {
  CheckboxRootAsHookContract,
  CheckboxRootExposes,
  CheckboxRootProps,
} from '../checkbox/types';
import type { SwitchRootAsHookContract, SwitchRootExposes, SwitchRootProps } from '../switch/types';
import type {
  ObservedStateHandle,
  BorrowedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
/** Finite, portable control values. No callback, DOM object, or opaque ref is a Prop. */
export type FieldValue = string | number | boolean | string[] | number[] | null;
export type FieldValidationMode = 'onBlur' | 'onChange' | 'manual';
export type FieldValidationReason = 'blur' | 'change' | 'manual';
export type FieldValidityFlag = 'valueMissing' | 'tooShort' | 'tooLong' | 'customError';
export type FieldStatus = 'unvalidated' | 'valid' | 'invalid';
export interface FieldRootProps {
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  invalid?: boolean;
  errors?: string[];
  defaultInvalid?: boolean;
  defaultErrors?: string[];
  validationMode?: FieldValidationMode;
  /** Consumer receives a versioned request and resolves it through an expose method. */
  externalValidation?: boolean;
}
export type FieldValidationResult = { invalid: boolean; errors?: string[] };
export type FieldValidationRequest = {
  requestId: string;
  value: FieldValue;
  reason: FieldValidationReason;
};
export type FieldValiditySnapshot = {
  status: FieldStatus;
  invalid: boolean;
  pending: boolean;
  dirty: boolean;
  touched: boolean;
  filled: boolean;
  focused: boolean;
  flags: FieldValidityFlag[];
  errors: string[];
};
export type FieldRootExposes = {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
  dirty: ExposeState<boolean>;
  touched: ExposeState<boolean>;
  filled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  required: ExposeState<boolean>;
  getValidity: ExposeMethod<() => FieldValiditySnapshot>;
  /** Internal anatomy notification, not a DOM event channel. */
  __fieldNotify: ExposeMethod<(reason: string) => void>;
  validate: ExposeMethod<(reason?: FieldValidationReason) => string | null>;
  resolveValidation: ExposeMethod<(requestId: string, result: FieldValidationResult) => boolean>;
  cancelValidation: ExposeMethod<() => void>;
  resetValidation: ExposeMethod<() => void>;
  focusControl: ExposeMethod<(options?: FocusRequestOptions) => boolean>;
  validationRequest: ExposeEvent<FieldValidationRequest>;
  validityChange: ExposeEvent<FieldValiditySnapshot>;
};
export type FieldRootAsHookContract = {
  state: {
    invalid: State<boolean>;
    pending: State<boolean>;
    dirty: State<boolean>;
    touched: State<boolean>;
    filled: State<boolean>;
    focused: State<boolean>;
    disabled: State<boolean>;
    readOnly: State<boolean>;
    required: State<boolean>;
  };
};
export interface FieldControlBindingProps {
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
}
export type FieldControlReport = {
  value: FieldValue;
  initialValue?: FieldValue;
  focused?: boolean;
  composing?: boolean;
  reason?: 'sync' | 'input' | 'change' | 'blur' | 'compositionend';
};
export type FieldControlBindingStates = {
  fieldDisabled: State<boolean>;
  fieldReadOnly: State<boolean>;
  fieldRequired: State<boolean>;
  invalid: State<boolean>;
  pending: State<boolean>;
};
export type FieldControlBindingHandles = {
  state: {
    [K in keyof FieldControlBindingStates]: BorrowedStateHandle<boolean, FieldControlBindingProps>;
  };
  report: (report: FieldControlReport) => boolean;
  setPolicy: (policy: { disabled?: boolean; readOnly?: boolean; required?: boolean }) => boolean;
};
export interface FieldControlProps {
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  placeholder?: string;
  name?: string;
  autoComplete?: string;
  inputMode?: 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search';
  enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
  ariaLabel?: string;
}
export type FieldControlValueChangeDetail = InputValueChangeDetail;
export type FieldControlChangeDetail = InputChangeDetail;
export type FieldControlCompositionDetail = InputCompositionDetail;
export type FieldControlStates = {
  value: State<string>;
  disabled: State<boolean>;
  readOnly: State<boolean>;
  focused: ObservedStateHandle<boolean, FieldControlProps>;
  focusVisible: ObservedStateHandle<boolean, FieldControlProps>;
  composing: State<boolean>;
};
export type FieldControlExposes = {
  value: ExposeState<string>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  composing: ExposeState<boolean>;
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
  required: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  blurSelf: ExposeMethod<() => void>;
  resetValue: ExposeMethod<() => boolean>;
  __implicitSubmitEligible: ExposeMethod<() => boolean>;
  valueChange: ExposeEvent<FieldControlValueChangeDetail>;
  change: ExposeEvent<FieldControlChangeDetail>;
  compositionStart: ExposeEvent<FieldControlCompositionDetail>;
  compositionUpdate: ExposeEvent<FieldControlCompositionDetail>;
  compositionEnd: ExposeEvent<FieldControlCompositionDetail>;
};
/** Authored child states are deliberately not flattened into the text-control handle. */
export type FieldControlAsHookContract = {
  state: FieldControlStates;
  asHooks: { 'as-field-control': Pick<FieldControlBindingHandles, 'state'> };
};
export interface FieldLabelProps {
  activation?: boolean;
}
export type FieldLabelExposes = { disabled: ExposeState<boolean>; required: ExposeState<boolean> };
export type FieldLabelAsHookContract = {
  state: { disabled: State<boolean>; required: State<boolean> };
};
export interface FieldDescriptionProps {}
export type FieldDescriptionExposes = {};
export interface FieldErrorProps {
  message?: string;
  keepMounted?: boolean;
}
export type FieldErrorExposes = {
  invalid: ExposeState<boolean>;
  hidden: ExposeState<boolean>;
  message: ExposeState<string>;
};
export type FieldErrorAsHookContract = {
  state: { invalid: State<boolean>; hidden: State<boolean>; message: State<string> };
};
export interface FieldValidityProps {}
export type FieldValidityExposes = Pick<
  FieldRootExposes,
  'getValidity' | 'invalid' | 'pending' | 'dirty' | 'touched' | 'filled' | 'focused'
>;
export type FieldValidityAsHookContract = {
  state: Pick<
    FieldRootAsHookContract['state'],
    'invalid' | 'pending' | 'dirty' | 'touched' | 'filled' | 'focused'
  >;
};

export type FieldCheckboxProps = CheckboxRootProps & FieldControlBindingProps;
export type FieldCheckboxExposes = CheckboxRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldCheckboxAsHookContract = CheckboxRootAsHookContract & {
  asHooks: { 'as-optional-field-control': Pick<FieldControlBindingHandles, 'state'> };
};
export type FieldSwitchProps = SwitchRootProps & FieldControlBindingProps;
export type FieldSwitchExposes = SwitchRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
  resetValue: ExposeMethod<() => boolean>;
};
export type FieldSwitchAsHookContract = SwitchRootAsHookContract & {
  asHooks: { 'as-optional-field-control': Pick<FieldControlBindingHandles, 'state'> };
};
export type FieldRadioGroupProps = RadioGroupRootProps & FieldControlBindingProps;
export type FieldRadioGroupExposes = RadioGroupRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldRadioGroupAsHookContract = RadioGroupRootAsHookContract;

/** A Field names and describes its control, so it refuses `labelledBy` and `describedBy`. */
export type FieldTextareaProps = TextareaRootProps;
export type FieldTextareaExposes = TextareaRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldTextareaAsHookContract = TextareaRootAsHookContract & {
  asHooks: { 'as-optional-field-control': Pick<FieldControlBindingHandles, 'state'> };
};
