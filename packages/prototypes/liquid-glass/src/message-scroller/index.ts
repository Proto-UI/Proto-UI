import type { Prototype } from '@proto.ui/core';
import type { MessageScrollerJumpExposes } from '@proto.ui/prototypes-base/message-scroller';
import jumpProto from './jump.proto';
import type { LiquidGlassMessageScrollerJumpProps } from './jump.proto';

export * from './message-scroller.proto';
export type { LiquidGlassMessageScrollerJumpProps };

export const messageScrollerJump: Prototype<
  LiquidGlassMessageScrollerJumpProps,
  MessageScrollerJumpExposes
> = jumpProto as unknown as Prototype<
  LiquidGlassMessageScrollerJumpProps,
  MessageScrollerJumpExposes
>;
export { messageScrollerJump as liquidGlassMessageScrollerJump };
