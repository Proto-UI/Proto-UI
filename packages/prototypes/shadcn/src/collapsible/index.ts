import type { Prototype } from '@proto.ui/core';
import collapsibleContentProto from './content.proto';
import collapsibleRootProto from './root.proto';
import collapsibleTriggerProto from './trigger.proto';
import type {
  ShadcnCollapsibleContentExposes,
  ShadcnCollapsibleContentProps,
  ShadcnCollapsibleRootExposes,
  ShadcnCollapsibleRootProps,
  ShadcnCollapsibleTriggerExposes,
  ShadcnCollapsibleTriggerProps,
} from './types';

const collapsibleRoot: Prototype<ShadcnCollapsibleRootProps, ShadcnCollapsibleRootExposes> =
  collapsibleRootProto as Prototype<ShadcnCollapsibleRootProps, ShadcnCollapsibleRootExposes>;
const collapsibleTrigger: Prototype<
  ShadcnCollapsibleTriggerProps,
  ShadcnCollapsibleTriggerExposes
> = collapsibleTriggerProto as Prototype<
  ShadcnCollapsibleTriggerProps,
  ShadcnCollapsibleTriggerExposes
>;
const collapsibleContent: Prototype<
  ShadcnCollapsibleContentProps,
  ShadcnCollapsibleContentExposes
> = collapsibleContentProto as Prototype<
  ShadcnCollapsibleContentProps,
  ShadcnCollapsibleContentExposes
>;

export type {
  ShadcnCollapsibleRootProps,
  ShadcnCollapsibleRootExposes,
  ShadcnCollapsibleRootAsHookContract,
  ShadcnCollapsibleTriggerProps,
  ShadcnCollapsibleTriggerExposes,
  ShadcnCollapsibleTriggerAsHookContract,
  ShadcnCollapsibleContentProps,
  ShadcnCollapsibleContentExposes,
  ShadcnCollapsibleContentAsHookContract,
} from './types';
export {
  collapsibleRoot,
  collapsibleRoot as shadcnCollapsibleRoot,
  collapsibleTrigger,
  collapsibleTrigger as shadcnCollapsibleTrigger,
  collapsibleContent,
  collapsibleContent as shadcnCollapsibleContent,
};
