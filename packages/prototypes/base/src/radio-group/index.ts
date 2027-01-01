import type { AsHookCaller, Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto, {
  asRadioGroupIndicator as asRadioGroupIndicatorProto,
} from './indicator.proto';
import type {
  RadioGroupIndicatorAsHookContract,
  RadioGroupIndicatorExposes,
  RadioGroupIndicatorProps,
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootAsHookContract,
  RadioGroupItemProps,
  RadioGroupItemExposes,
  RadioGroupItemAsHookContract,
} from './types';
import radioGroupRootProto, { asRadioGroupRoot as asRadioGroupRootProto } from './root.proto';
import radioGroupItemProto, { asRadioGroupItem as asRadioGroupItemProto } from './item.proto';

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
export const asRadioGroupRoot: AsHookCaller<
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootAsHookContract
> = asRadioGroupRootProto as unknown as AsHookCaller<
  RadioGroupRootProps,
  RadioGroupRootExposes,
  RadioGroupRootAsHookContract
>;
export const radioGroupRoot: Prototype<RadioGroupRootProps, RadioGroupRootExposes> =
  radioGroupRootProto as unknown as Prototype<RadioGroupRootProps, RadioGroupRootExposes>;
export const asRadioGroupItem: AsHookCaller<
  RadioGroupItemProps,
  RadioGroupItemExposes,
  RadioGroupItemAsHookContract
> = asRadioGroupItemProto as unknown as AsHookCaller<
  RadioGroupItemProps,
  RadioGroupItemExposes,
  RadioGroupItemAsHookContract
>;
export const radioGroupItem: Prototype<RadioGroupItemProps, RadioGroupItemExposes> =
  radioGroupItemProto as unknown as Prototype<RadioGroupItemProps, RadioGroupItemExposes>;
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
