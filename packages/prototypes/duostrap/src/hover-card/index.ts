import type { Prototype } from '@proto.ui/core';
import type {
  HoverCardContentExposes,
  HoverCardContentProps,
  HoverCardRootExposes,
  HoverCardRootProps,
  HoverCardTriggerExposes,
  HoverCardTriggerProps,
} from '@proto.ui/prototypes-base/hover-card';
import hoverCardContentProto from './content.proto';
import hoverCardRootProto from './root.proto';
import hoverCardTriggerProto from './trigger.proto';

export const hoverCardRoot: Prototype<HoverCardRootProps, HoverCardRootExposes> =
  hoverCardRootProto as Prototype<HoverCardRootProps, HoverCardRootExposes>;
export const hoverCardTrigger: Prototype<HoverCardTriggerProps, HoverCardTriggerExposes> =
  hoverCardTriggerProto as Prototype<HoverCardTriggerProps, HoverCardTriggerExposes>;
export const hoverCardContent: Prototype<HoverCardContentProps, HoverCardContentExposes> =
  hoverCardContentProto as Prototype<HoverCardContentProps, HoverCardContentExposes>;
export default hoverCardRoot;
export type {
  HoverCardRootProps,
  HoverCardRootExposes,
  HoverCardTriggerProps,
  HoverCardTriggerExposes,
  HoverCardContentProps,
  HoverCardContentExposes,
} from '@proto.ui/prototypes-base/hover-card';
