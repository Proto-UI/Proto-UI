import type { Prototype } from '@proto.ui/core';
import type {
  BrutalistSelectContentExposes,
  BrutalistSelectContentProps,
  BrutalistSelectValueExposes,
  BrutalistSelectValueProps,
} from './types';
import { webRetainedSelectContent as webRetainedSelectContentProto } from './content.proto';
import selectValueProto from './value.proto';

export { default as selectRoot } from './root.proto';
export { default as selectTrigger } from './trigger.proto';
export { default as selectContent } from './content.proto';
export const webRetainedSelectContent = webRetainedSelectContentProto as Prototype<
  BrutalistSelectContentProps,
  BrutalistSelectContentExposes
>;
export { default as selectItem } from './item.proto';
export { default as brutalistSelectRoot } from './root.proto';
export { default as brutalistSelectTrigger } from './trigger.proto';
export { default as brutalistSelectContent } from './content.proto';
export { default as brutalistSelectItem } from './item.proto';

const selectValue: Prototype<BrutalistSelectValueProps, BrutalistSelectValueExposes> =
  selectValueProto as Prototype<BrutalistSelectValueProps, BrutalistSelectValueExposes>;

export { selectValue, selectValue as brutalistSelectValue };

export type {
  BrutalistSelectRootProps,
  BrutalistSelectRootExposes,
  BrutalistSelectRootAsHookContract,
  BrutalistSelectTriggerProps,
  BrutalistSelectTriggerExposes,
  BrutalistSelectTriggerAsHookContract,
  BrutalistSelectValueProps,
  BrutalistSelectValueExposes,
  BrutalistSelectValueAsHookContract,
  BrutalistSelectContentProps,
  BrutalistSelectContentExposes,
  BrutalistSelectContentAsHookContract,
  BrutalistSelectItemProps,
  BrutalistSelectItemExposes,
  BrutalistSelectItemAsHookContract,
} from './types';
