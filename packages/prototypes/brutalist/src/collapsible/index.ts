import type { Prototype } from '@proto.ui/core';
import collapsibleContentProto from './content.proto';
import collapsibleRootProto from './root.proto';
import collapsibleTriggerProto from './trigger.proto';
import type {
  BrutalistCollapsibleContentExposes,
  BrutalistCollapsibleContentProps,
  BrutalistCollapsibleRootExposes,
  BrutalistCollapsibleRootProps,
  BrutalistCollapsibleTriggerExposes,
  BrutalistCollapsibleTriggerProps,
} from './types';

const collapsibleRoot: Prototype<BrutalistCollapsibleRootProps, BrutalistCollapsibleRootExposes> =
  collapsibleRootProto as Prototype<BrutalistCollapsibleRootProps, BrutalistCollapsibleRootExposes>;
const collapsibleTrigger: Prototype<
  BrutalistCollapsibleTriggerProps,
  BrutalistCollapsibleTriggerExposes
> = collapsibleTriggerProto as Prototype<
  BrutalistCollapsibleTriggerProps,
  BrutalistCollapsibleTriggerExposes
>;
const collapsibleContent: Prototype<
  BrutalistCollapsibleContentProps,
  BrutalistCollapsibleContentExposes
> = collapsibleContentProto as Prototype<
  BrutalistCollapsibleContentProps,
  BrutalistCollapsibleContentExposes
>;

export type {
  BrutalistCollapsibleRootProps,
  BrutalistCollapsibleRootExposes,
  BrutalistCollapsibleRootAsHookContract,
  BrutalistCollapsibleTriggerProps,
  BrutalistCollapsibleTriggerExposes,
  BrutalistCollapsibleTriggerAsHookContract,
  BrutalistCollapsibleContentProps,
  BrutalistCollapsibleContentExposes,
  BrutalistCollapsibleContentAsHookContract,
} from './types';
export {
  collapsibleRoot,
  collapsibleRoot as brutalistCollapsibleRoot,
  collapsibleTrigger,
  collapsibleTrigger as brutalistCollapsibleTrigger,
  collapsibleContent,
  collapsibleContent as brutalistCollapsibleContent,
};
