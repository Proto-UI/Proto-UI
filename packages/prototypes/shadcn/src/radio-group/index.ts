import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import radioGroupItemProto from './item.proto';
import type {
  ShadcnRadioGroupIndicatorExposes,
  ShadcnRadioGroupIndicatorProps,
  ShadcnRadioGroupItemExposes,
  ShadcnRadioGroupItemProps,
} from './types';

export { default as ShadcnRadioGroupRoot, default as shadcnRadioGroupRoot } from './root.proto';
export const shadcnRadioGroupItem = radioGroupItemProto as unknown as Prototype<
  ShadcnRadioGroupItemProps,
  ShadcnRadioGroupItemExposes
>;
export { shadcnRadioGroupItem as ShadcnRadioGroupItem };
export const shadcnRadioGroupIndicator: Prototype<
  ShadcnRadioGroupIndicatorProps,
  ShadcnRadioGroupIndicatorExposes
> = radioGroupIndicatorProto as Prototype<
  ShadcnRadioGroupIndicatorProps,
  ShadcnRadioGroupIndicatorExposes
>;
export { shadcnRadioGroupIndicator as ShadcnRadioGroupIndicator };
export type {
  ShadcnRadioGroupRootProps,
  ShadcnRadioGroupRootExposes,
  ShadcnRadioGroupRootStateHandles,
  ShadcnRadioGroupRootAsHookContract,
  ShadcnRadioGroupItemProps,
  ShadcnRadioGroupItemExposes,
  ShadcnRadioGroupItemStateHandles,
  ShadcnRadioGroupItemAsHookContract,
  ShadcnRadioGroupIndicatorProps,
  ShadcnRadioGroupIndicatorExposes,
  ShadcnRadioGroupIndicatorStateHandles,
  ShadcnRadioGroupIndicatorAsHookContract,
} from './types';
