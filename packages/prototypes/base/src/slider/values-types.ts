import type { ExposeEvent, ExposeMethod, ExposeState, FocusRequestOptions } from '@proto.ui/core';
import type {
  DerivedHandle,
  Focusable,
  PropHandle,
  Renderer,
  StateHandle,
  TemplateNode,
} from '@proto.ui/core/authoring';
import type { SliderValuesCollisionBehavior } from './values-numeric';

export type { SliderValuesCollisionBehavior };
export interface SliderValuesRootProps {
  value?: readonly number[];
  defaultValue?: readonly number[];
  min?: number;
  max?: number;
  step?: number;
  largeStep?: number;
  minStepsBetweenValues?: number;
  thumbCollisionBehavior?: SliderValuesCollisionBehavior;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  orientation?: 'horizontal' | 'vertical';
  direction?: 'ltr' | 'rtl';
  ariaLabel?: string;
}
export type SliderValuesEvent = {
  value: number[];
  /** The slot that moved, or -1 for the whole list. */
  activeThumbIndex: number;
  reason: string;
};
export type SliderValuesRootExposes = {
  values: ExposeState<readonly number[]>;
  displayValues: ExposeState<readonly number[]>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  ready: ExposeState<boolean>;
  diagnostic: ExposeState<string>;
  activeIndex: ExposeState<number>;
  interacting: ExposeState<boolean>;
  getValue: ExposeMethod<() => number[]>;
  getDisplayValue: ExposeMethod<() => number[]>;
  requestValues: ExposeMethod<(values: readonly number[]) => boolean>;
  requestThumbValue: ExposeMethod<(index: number, value: number) => boolean>;
  requestKeyboardValue: ExposeMethod<(index: number, key: string, shift?: boolean) => boolean>;
  beginInteraction: ExposeMethod<(index?: number) => boolean>;
  requestInteractionValue: ExposeMethod<(value: number) => boolean>;
  commitValue: ExposeMethod<() => boolean>;
  cancelInteraction: ExposeMethod<() => boolean>;
  resetValue: ExposeMethod<() => boolean>;
  focusSelf: ExposeMethod<() => void>;
  valueChange: ExposeEvent<SliderValuesEvent>;
  valueCommit: ExposeEvent<SliderValuesEvent>;
};
export interface SliderValuesRootHookResult {
  readonly orientation: PropHandle<'horizontal' | 'vertical'>;
  readonly direction: PropHandle<'ltr' | 'rtl'>;
  readonly values: StateHandle<number[]>;
  readonly displayValues: DerivedHandle<number[]>;
  readonly disabled: DerivedHandle<boolean>;
  readonly readOnly: DerivedHandle<boolean>;
  readonly ready: DerivedHandle<boolean>;
  readonly diagnostic: DerivedHandle<string>;
  readonly activeIndex: StateHandle<number>;
  readonly interacting: StateHandle<boolean>;
  render(renderer: Renderer): TemplateNode | null;
}
export interface SliderValuesPartProps {
  index?: number;
  startIndex?: number;
  endIndex?: number;
  disabled?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  valueText?: string;
}
export interface SliderValuesPartHookResult {
  readonly value: StateHandle<number>;
  readonly percentage: StateHandle<number>;
  readonly startPercentage: StateHandle<number>;
  readonly endPercentage: StateHandle<number>;
  readonly extent: StateHandle<number>;
  readonly index: StateHandle<number>;
  readonly disabled: DerivedHandle<boolean>;
  readonly readOnly: DerivedHandle<boolean>;
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
}
export interface SliderValuesValueHookResult extends SliderValuesPartHookResult {
  readonly valueText: StateHandle<string>;
}
export interface SliderValuesThumbHookResult extends SliderValuesPartHookResult {
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly dragging: DerivedHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
}
export type SliderValuesPartExposes = {
  value: ExposeState<number>;
  percentage: ExposeState<number>;
  startPercentage: ExposeState<number>;
  endPercentage: ExposeState<number>;
  extent: ExposeState<number>;
  index: ExposeState<number>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  orientation: ExposeState<string>;
  direction: ExposeState<string>;
};
export type SliderValuesThumbExposes = SliderValuesPartExposes & {
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
