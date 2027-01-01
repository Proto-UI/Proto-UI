import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import type {
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupItemProps,
  RadioGroupItemExposes,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorProps,
} from '@proto.ui/prototypes-base/radio-group';

import root from './root.proto';
import item from './item.proto';

export const radioGroupRoot = root as Prototype<RadioGroupRootProps, RadioGroupRootExposes>;
// The authoring entry erases its hook signature; Base supplies the required value prop and exposes.
export const radioGroupItem = item as unknown as Prototype<
  RadioGroupItemProps,
  RadioGroupItemExposes
>;
export const radioGroupIndicator: Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes> =
  radioGroupIndicatorProto as Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes>;
export type * from '@proto.ui/prototypes-base/radio-group';
