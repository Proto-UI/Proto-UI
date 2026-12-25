import type { Prototype } from '@proto.ui/core';
import type {
  MessageScrollerJumpExposes,
  MessageScrollerJumpProps,
} from '@proto.ui/prototypes-base/message-scroller';
import jumpProto from './jump.proto';

export * from './message-scroller.proto';

export const messageScrollerJump: Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
> = jumpProto as unknown as Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
>;
export { messageScrollerJump as brutalistMessageScrollerJump };
