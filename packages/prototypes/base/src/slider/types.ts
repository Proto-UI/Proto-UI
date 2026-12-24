import type {
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
import type {
  DerivedHandle,
  EventHandle,
  Focusable,
  PropHandle,
  StateHandle,
} from '@proto.ui/core/authoring';
export interface SliderRootProps {
  value?: number;
  defaultValue?: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  readOnly?: boolean;
  orientation?: 'horizontal' | 'vertical';
  direction?: 'ltr' | 'rtl';
  ariaLabel?: string;
  valueText?: string;
}
export type SliderStates = {
  value: State<number>;
  percentage: State<number>;
  displayPercentage: State<number>;
  disabled: State<boolean>;
  readOnly: State<boolean>;
  dragging: State<boolean>;
  orientation: State<string>;
};
export type SliderRootExposes = {
  value: ExposeState<number>;
  percentage: ExposeState<number>;
  displayPercentage: ExposeState<number>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
  orientation: ExposeState<string>;
  resetValue: ExposeMethod<() => boolean>;
  requestValue: ExposeMethod<(value: number) => boolean>;
  beginInteraction: ExposeMethod<() => boolean>;
  commitValue: ExposeMethod<() => void>;
  cancelInteraction: ExposeMethod<() => void>;
  valueChange: ExposeEvent<{ value: number }>;
  valueCommit: ExposeEvent<{ value: number }>;
};
export interface SliderRootHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: DerivedHandle<number>;
  readonly displayPercentage: DerivedHandle<number>;
  readonly disabled: DerivedHandle<boolean>;
  readonly readOnly: DerivedHandle<boolean>;
  readonly dragging: StateHandle<boolean>;
  readonly orientation: PropHandle<'horizontal' | 'vertical'>;
  readonly valueChange: EventHandle<{ value: number }>;
  readonly valueCommit: EventHandle<{ value: number }>;
}
export interface SliderPartHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly displayPercentage: StateHandle<number>;
  readonly disabled: StateHandle<boolean>;
  readonly readOnly: StateHandle<boolean>;
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
}
export interface SliderThumbHookResult extends SliderPartHookResult {
  readonly focusVisible: Focusable['focusVisible'];
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
}
export interface SliderValueHookResult extends SliderPartHookResult {
  readonly valueText: StateHandle<string>;
}
export interface SliderPartProps {}

/** Read-only facts registered by every Slider part; editing requests remain on Root. */
export type SliderPartExposes = {
  value: ExposeState<number>;
  percentage: ExposeState<number>;
  displayPercentage: ExposeState<number>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  orientation: ExposeState<string>;
  direction: ExposeState<string>;
};
export type SliderThumbExposes = SliderPartExposes & {
  focusVisible: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  resetValue: ExposeMethod<() => boolean>;
};
export type SliderFieldThumbExposes = SliderThumbExposes & {
  [K in keyof import('../field').FieldControlBindingStates]: ExposeState<boolean>;
};
