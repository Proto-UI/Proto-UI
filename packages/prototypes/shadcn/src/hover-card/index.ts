import type { Prototype } from '@proto.ui/core';
import hoverCardContentProto from './content.proto';
import hoverCardRootProto from './root.proto';
import hoverCardTriggerProto from './trigger.proto';
import type {
  ShadcnHoverCardContentExposes,
  ShadcnHoverCardContentProps,
  ShadcnHoverCardRootExposes,
  ShadcnHoverCardRootProps,
  ShadcnHoverCardTriggerExposes,
  ShadcnHoverCardTriggerProps,
} from './types';

export type {
  ShadcnHoverCardRootProps,
  ShadcnHoverCardRootExposes,
  ShadcnHoverCardRootAsHookContract,
  ShadcnHoverCardTriggerProps,
  ShadcnHoverCardTriggerExposes,
  ShadcnHoverCardTriggerAsHookContract,
  ShadcnHoverCardContentProps,
  ShadcnHoverCardContentExposes,
  ShadcnHoverCardContentAsHookContract,
} from './types';

export const hoverCardRoot: Prototype<ShadcnHoverCardRootProps, ShadcnHoverCardRootExposes> =
  hoverCardRootProto as Prototype<ShadcnHoverCardRootProps, ShadcnHoverCardRootExposes>;
export const hoverCardTrigger: Prototype<
  ShadcnHoverCardTriggerProps,
  ShadcnHoverCardTriggerExposes
> = hoverCardTriggerProto as Prototype<ShadcnHoverCardTriggerProps, ShadcnHoverCardTriggerExposes>;
export const hoverCardContent: Prototype<
  ShadcnHoverCardContentProps,
  ShadcnHoverCardContentExposes
> = hoverCardContentProto as Prototype<ShadcnHoverCardContentProps, ShadcnHoverCardContentExposes>;
export { default as shadcnHoverCardRoot } from './root.proto';
export { default as shadcnHoverCardTrigger } from './trigger.proto';
export { default as shadcnHoverCardContent } from './content.proto';
