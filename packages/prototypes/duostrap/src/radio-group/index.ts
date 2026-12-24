import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import type {
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorProps,
} from '@proto.ui/prototypes-base/radio-group';

export { default as radioGroupRoot } from './root.proto';
export { default as radioGroupItem } from './item.proto';
export const radioGroupIndicator: Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes> =
  radioGroupIndicatorProto as Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes>;
export type * from '@proto.ui/prototypes-base/radio-group';
