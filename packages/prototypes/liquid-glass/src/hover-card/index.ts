import type { Prototype } from '@proto.ui/core';
import type {
  HoverCardContentExposes,
  HoverCardContentProps,
  HoverCardRootExposes,
  HoverCardRootProps,
  HoverCardTriggerExposes,
  HoverCardTriggerProps,
} from '@proto.ui/prototypes-base/hover-card';
import hoverCardContentProto, {
  type LiquidGlassHoverCardContentProps,
} from './content.proto';
import hoverCardRootProto from './root.proto';
import hoverCardTriggerProto from './trigger.proto';

export const hoverCardRoot: Prototype<HoverCardRootProps, HoverCardRootExposes> =
  hoverCardRootProto as Prototype<HoverCardRootProps, HoverCardRootExposes>;
export const hoverCardTrigger: Prototype<HoverCardTriggerProps, HoverCardTriggerExposes> =
  hoverCardTriggerProto as Prototype<HoverCardTriggerProps, HoverCardTriggerExposes>;
export const hoverCardContent: Prototype<
  LiquidGlassHoverCardContentProps,
  HoverCardContentExposes
> = hoverCardContentProto as Prototype<LiquidGlassHoverCardContentProps, HoverCardContentExposes>;
export default hoverCardRoot;
export type { LiquidGlassHoverCardContentProps };
export type {
  HoverCardRootProps,
  HoverCardRootExposes,
  HoverCardTriggerProps,
  HoverCardTriggerExposes,
  HoverCardContentProps,
  HoverCardContentExposes,
} from '@proto.ui/prototypes-base/hover-card';
