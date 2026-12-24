import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import type { ShadcnRadioGroupIndicatorExposes, ShadcnRadioGroupIndicatorProps } from './types';

export { default as ShadcnRadioGroupRoot, default as shadcnRadioGroupRoot } from './root.proto';
export { default as ShadcnRadioGroupItem, default as shadcnRadioGroupItem } from './item.proto';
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
