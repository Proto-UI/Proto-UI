import type { Prototype } from '@proto.ui/core';
import radioGroupIndicatorProto from './indicator.proto';
import type {
  BrutalistRadioGroupIndicatorExposes,
  BrutalistRadioGroupIndicatorProps,
} from './types';

export {
  default as BrutalistRadioGroupRoot,
  default as brutalistRadioGroupRoot,
} from './root.proto';
export {
  default as BrutalistRadioGroupItem,
  default as brutalistRadioGroupItem,
} from './item.proto';
export const brutalistRadioGroupIndicator: Prototype<
  BrutalistRadioGroupIndicatorProps,
  BrutalistRadioGroupIndicatorExposes
> = radioGroupIndicatorProto as Prototype<
  BrutalistRadioGroupIndicatorProps,
  BrutalistRadioGroupIndicatorExposes
>;
export { brutalistRadioGroupIndicator as BrutalistRadioGroupIndicator };
export type {
  BrutalistRadioGroupRootProps,
  BrutalistRadioGroupRootExposes,
  BrutalistRadioGroupRootStateHandles,
  BrutalistRadioGroupRootAsHookContract,
  BrutalistRadioGroupItemProps,
  BrutalistRadioGroupItemExposes,
  BrutalistRadioGroupItemStateHandles,
  BrutalistRadioGroupItemAsHookContract,
  BrutalistRadioGroupIndicatorProps,
  BrutalistRadioGroupIndicatorExposes,
  BrutalistRadioGroupIndicatorStateHandles,
  BrutalistRadioGroupIndicatorAsHookContract,
} from './types';
