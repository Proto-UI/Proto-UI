import type { AsHookCaller, Prototype } from '@proto.ui/core';
import hoverCardRootProto, { asHoverCardRoot as asHoverCardRootProto } from './root.proto';
import hoverCardTriggerProto, {
  asHoverCardTrigger as asHoverCardTriggerProto,
} from './trigger.proto';
import hoverCardContentProto, {
  asHoverCardContent as asHoverCardContentProto,
} from './content.proto';
import type {
  HoverCardContentAsHookContract,
  HoverCardContentExposes,
  HoverCardContentProps,
  HoverCardRootAsHookContract,
  HoverCardRootExposes,
  HoverCardRootProps,
  HoverCardTriggerAsHookContract,
  HoverCardTriggerExposes,
  HoverCardTriggerProps,
} from './types';

export type {
  HoverCardContentAsHookContract,
  HoverCardContentExposes,
  HoverCardContentProps,
  HoverCardContentStateHandles,
  HoverCardContentHandles,
  HoverCardAlign,
  HoverCardSide,
  HoverCardInteractionPart,
  HoverCardReleaseInteraction,
  HoverCardRootAsHookContract,
  HoverCardRootExposes,
  HoverCardRootProps,
  HoverCardRootStateHandles,
  HoverCardTriggerAsHookContract,
  HoverCardTriggerExposes,
  HoverCardTriggerProps,
  HoverCardTriggerStateHandles,
} from './types';
export type { HoverCardContextValue } from './shared';
export type { HoverCardContentBehavior, HoverCardContentDefaults } from './content.proto';

export { HOVER_CARD_CONTEXT, HOVER_CARD_FAMILY } from './shared';

export const asHoverCardRoot: AsHookCaller<
  HoverCardRootProps,
  HoverCardRootExposes,
  HoverCardRootAsHookContract
> = asHoverCardRootProto as unknown as AsHookCaller<
  HoverCardRootProps,
  HoverCardRootExposes,
  HoverCardRootAsHookContract
>;
export const hoverCardRoot: Prototype<HoverCardRootProps, HoverCardRootExposes> =
  hoverCardRootProto as unknown as Prototype<HoverCardRootProps, HoverCardRootExposes>;

export const asHoverCardTrigger: AsHookCaller<
  HoverCardTriggerProps,
  HoverCardTriggerExposes,
  HoverCardTriggerAsHookContract
> = asHoverCardTriggerProto as unknown as AsHookCaller<
  HoverCardTriggerProps,
  HoverCardTriggerExposes,
  HoverCardTriggerAsHookContract
>;
export const hoverCardTrigger: Prototype<HoverCardTriggerProps, HoverCardTriggerExposes> =
  hoverCardTriggerProto as unknown as Prototype<HoverCardTriggerProps, HoverCardTriggerExposes>;

export const asHoverCardContent: AsHookCaller<
  HoverCardContentProps,
  HoverCardContentExposes,
  HoverCardContentAsHookContract
> = asHoverCardContentProto as unknown as AsHookCaller<
  HoverCardContentProps,
  HoverCardContentExposes,
  HoverCardContentAsHookContract
>;
export const hoverCardContent: Prototype<HoverCardContentProps, HoverCardContentExposes> =
  hoverCardContentProto as unknown as Prototype<HoverCardContentProps, HoverCardContentExposes>;

export default hoverCardRoot;
