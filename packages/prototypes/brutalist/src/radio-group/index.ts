import type { Prototype } from '@proto.ui/core/authoring';
import radioGroupIndicatorProto from './indicator.proto';
import radioGroupItemProto from './item.proto';
import type {
  BrutalistRadioGroupIndicatorExposes,
  BrutalistRadioGroupIndicatorProps,
  BrutalistRadioGroupItemExposes,
  BrutalistRadioGroupItemProps,
} from './types';

export {
  default as BrutalistRadioGroupRoot,
  default as brutalistRadioGroupRoot,
} from './root.proto';
// Base 要求必填的 value，Authoring 返回的通用原型类型不携带此约束。
export const brutalistRadioGroupItem = radioGroupItemProto as unknown as Prototype<
  BrutalistRadioGroupItemProps,
  BrutalistRadioGroupItemExposes
>;
export { brutalistRadioGroupItem as BrutalistRadioGroupItem };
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
