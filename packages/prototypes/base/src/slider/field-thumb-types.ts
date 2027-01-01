import type { ExposeState, ObservedStateHandle, State } from '@proto.ui/core';
import type { FieldControlBindingHandles, FieldControlBindingStates } from '../field';
import type { SliderPartProps, SliderThumbExposes } from './types';

export type SliderFieldThumbExposes = SliderThumbExposes & {
  [K in keyof FieldControlBindingStates]: ExposeState<boolean>;
};
/** What a skin takes over. The Field's own facts stand apart from those of the Thumb. */
export type SliderFieldThumbAsHookContract = {
  state: {
    value: State<number>;
    percentage: State<number>;
    displayPercentage: State<number>;
    disabled: State<boolean>;
    readOnly: State<boolean>;
    orientation: State<string>;
    direction: State<string>;
    focusVisible: ObservedStateHandle<boolean, SliderPartProps>;
    hovered: State<boolean>;
    pressed: State<boolean>;
  };
  asHooks: { 'as-field-control': Pick<FieldControlBindingHandles, 'state'> };
};
