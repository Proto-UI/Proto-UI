import type { ExposeState } from '@proto.ui/core';
import type { FieldControlBindingStates } from '../field';
import type { SliderThumbExposes } from './types';

export type SliderFieldThumbExposes = SliderThumbExposes & {
  [K in keyof FieldControlBindingStates]: ExposeState<boolean>;
};
