import type { Prototype } from '@proto.ui/core';
import collapsibleContent from './content.proto';
import collapsibleRootProto from './root.proto';
import collapsibleTriggerProto from './trigger.proto';
import type {
  DuostrapCollapsibleRootExposes,
  DuostrapCollapsibleRootProps,
  DuostrapCollapsibleTriggerExposes,
  DuostrapCollapsibleTriggerProps,
} from './types';

const collapsibleRoot: Prototype<DuostrapCollapsibleRootProps, DuostrapCollapsibleRootExposes> =
  collapsibleRootProto as Prototype<DuostrapCollapsibleRootProps, DuostrapCollapsibleRootExposes>;
const collapsibleTrigger: Prototype<
  DuostrapCollapsibleTriggerProps,
  DuostrapCollapsibleTriggerExposes
> = collapsibleTriggerProto as Prototype<
  DuostrapCollapsibleTriggerProps,
  DuostrapCollapsibleTriggerExposes
>;

export type {
  DuostrapCollapsibleRootProps,
  DuostrapCollapsibleRootExposes,
  DuostrapCollapsibleRootAsHookContract,
  DuostrapCollapsibleTriggerProps,
  DuostrapCollapsibleTriggerExposes,
  DuostrapCollapsibleTriggerAsHookContract,
  DuostrapCollapsibleContentProps,
  DuostrapCollapsibleContentExposes,
  DuostrapCollapsibleContentAsHookContract,
} from './types';
export {
  collapsibleRoot,
  collapsibleRoot as duostrapCollapsibleRoot,
  collapsibleTrigger,
  collapsibleTrigger as duostrapCollapsibleTrigger,
  collapsibleContent,
  collapsibleContent as duostrapCollapsibleContent,
};
