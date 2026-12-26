import type { Prototype } from '@proto.ui/core';
import hoverCardContentProto from './content.proto';
import hoverCardRootProto from './root.proto';
import hoverCardTriggerProto from './trigger.proto';
import type {
  BrutalistHoverCardContentExposes,
  BrutalistHoverCardContentProps,
  BrutalistHoverCardRootExposes,
  BrutalistHoverCardRootProps,
  BrutalistHoverCardTriggerExposes,
  BrutalistHoverCardTriggerProps,
} from './types';

export type {
  BrutalistHoverCardRootProps,
  BrutalistHoverCardRootExposes,
  BrutalistHoverCardRootAsHookContract,
  BrutalistHoverCardTriggerProps,
  BrutalistHoverCardTriggerExposes,
  BrutalistHoverCardTriggerAsHookContract,
  BrutalistHoverCardContentProps,
  BrutalistHoverCardContentExposes,
  BrutalistHoverCardContentAsHookContract,
} from './types';

export const hoverCardRoot: Prototype<BrutalistHoverCardRootProps, BrutalistHoverCardRootExposes> =
  hoverCardRootProto as Prototype<BrutalistHoverCardRootProps, BrutalistHoverCardRootExposes>;
export const hoverCardTrigger: Prototype<
  BrutalistHoverCardTriggerProps,
  BrutalistHoverCardTriggerExposes
> = hoverCardTriggerProto as Prototype<
  BrutalistHoverCardTriggerProps,
  BrutalistHoverCardTriggerExposes
>;
export const hoverCardContent: Prototype<
  BrutalistHoverCardContentProps,
  BrutalistHoverCardContentExposes
> = hoverCardContentProto as Prototype<
  BrutalistHoverCardContentProps,
  BrutalistHoverCardContentExposes
>;
export { default as brutalistHoverCardRoot } from './root.proto';
export { default as brutalistHoverCardTrigger } from './trigger.proto';
export { default as brutalistHoverCardContent } from './content.proto';
