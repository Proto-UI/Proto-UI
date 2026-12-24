import type { AsHookCaller, Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto, {
  asRadioGroupIndicator as asRadioGroupIndicatorProto,
} from './indicator.proto';
import type {
  RadioGroupIndicatorAsHookContract,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorProps,
} from './types';

export type {
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootStateHandles,
  RadioGroupRootAsHookContract,
  RadioGroupValueChangeDetail,
  RadioGroupItemProps,
  RadioGroupItemExposes,
  RadioGroupItemStateHandles,
  RadioGroupItemAsHookContract,
  RadioGroupItemSelectDetail,
  RadioGroupIndicatorProps,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorStateHandles,
  RadioGroupIndicatorAsHookContract,
} from './types';
export { RADIO_GROUP_FAMILY } from './shared';
export { asRadioGroupRoot, default as radioGroupRoot } from './root.proto';
export { asRadioGroupItem, default as radioGroupItem } from './item.proto';
export type { RadioGroupIndicatorHookResult } from './indicator.proto';
export const asRadioGroupIndicator: AsHookCaller<
  RadioGroupIndicatorProps,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorAsHookContract
> = asRadioGroupIndicatorProto as unknown as AsHookCaller<
  RadioGroupIndicatorProps,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorAsHookContract
>;
export const radioGroupIndicator: Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes> =
  radioGroupIndicatorProto as Prototype<RadioGroupIndicatorProps, RadioGroupIndicatorExposes>;
