import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
export type NumberFieldFormatOptions = Omit<
  Pick<
    Intl.NumberFormatOptions,
    | 'style'
    | 'currency'
    | 'currencyDisplay'
    | 'currencySign'
    | 'useGrouping'
    | 'minimumIntegerDigits'
    | 'minimumFractionDigits'
    | 'maximumFractionDigits'
    | 'minimumSignificantDigits'
    | 'maximumSignificantDigits'
    | 'signDisplay'
  >,
  'style'
> & { style?: 'decimal' | 'currency' | 'percent' };
export interface NumberFieldRootProps {
  value?: number | null;
  defaultValue?: number | null;
  /** Explicit null removes this bound; omission retains the 0/100 defaults. */
  min?: number | null;
  max?: number | null;
  step?: number;
  /** False preserves finite edits/initial values; step still controls stepping. */
  snapToStep?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  /** Native editor requirement, combined with any enclosing Field requirement. */
  required?: boolean;
  ariaLabel?: string;
  name?: string;
  /** Allow an empty editor draft to commit null; explicit null props are always supported. */
  allowEmpty?: boolean;
  locale?: string;
  formatOptions?: NumberFieldFormatOptions;
  /** Opt in to dragging the Label to adjust the value. */
  scrub?: boolean;
  /** Number of steps per initial Label width (dimensionless, not host pixels). */
  scrubSteps?: number;
  direction?: 'ltr' | 'rtl';
}
export type NumberFieldRootExposes = {
  /** Numeric readout; consult empty or getValue() when nullable values are used. */
  value: ExposeState<number>;
  empty: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
  formatInvalid: ExposeState<boolean>;
  draft: ExposeState<string>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  resetValue: ExposeMethod<() => boolean>;
  getValue: ExposeMethod<() => number | null>;
  requestValue: ExposeMethod<(value: number | null) => boolean>;
  requestInput: ExposeMethod<(text: string, composing?: boolean) => boolean>;
  commitValue: ExposeMethod<() => void>;
  stepBy: ExposeMethod<(direction: number) => boolean>;
  beginScrub: ExposeMethod<() => boolean>;
  scrubBy: ExposeMethod<(totalDelta: number) => boolean>;
  endScrub: ExposeMethod<() => boolean>;
  cancelScrub: ExposeMethod<() => boolean>;
  valueChange: ExposeEvent<{ value: number | null }>;
  valueCommit: ExposeEvent<{ value: number | null }>;
};
export type NumberFieldRootAsHookContract = {
  state: {
    value: State<number>;
    empty: State<boolean>;
    dragging: State<boolean>;
    formatInvalid: State<boolean>;
    draft: State<string>;
    disabled: State<boolean>;
    readOnly: State<boolean>;
  };
};
export interface NumberFieldPartProps {}

export type NumberFieldInputExposes = {
  value: ExposeState<number>;
  empty: ExposeState<boolean>;
  getValue: ExposeMethod<() => number | null>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  required: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<() => void>;
  resetValue: ExposeMethod<() => boolean>;
  __implicitSubmitEligible: ExposeMethod<() => boolean>;
};
export type NumberFieldInputAsHookContract = {
  state: {
    disabled: State<boolean>;
    focusVisible: ObservedStateHandle<boolean, NumberFieldPartProps>;
    value: State<number>;
    empty: State<boolean>;
    readOnly: State<boolean>;
    required: State<boolean>;
    focused: ObservedStateHandle<boolean, NumberFieldPartProps>;
  };
};
export type NumberFieldControlAsHookContract = NumberFieldInputAsHookContract & {
  asHooks: { 'as-field-control': Pick<import('../field').FieldControlBindingHandles, 'state'> };
};
export type NumberFieldControlExposes = NumberFieldInputExposes & {
  [K in keyof import('../field').FieldControlBindingStates]: ExposeState<boolean>;
};
export type NumberFieldStepExposes = {
  disabled: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
};
export type NumberFieldLabelExposes = {};
export type NumberFieldStepAsHookContract = {
  state: {
    disabled: State<boolean>;
    focusVisible: ObservedStateHandle<boolean, NumberFieldPartProps>;
  };
};
