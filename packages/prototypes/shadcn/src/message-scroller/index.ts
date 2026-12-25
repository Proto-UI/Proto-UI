import type { Prototype } from '@proto.ui/core';
import type { MessageScrollerJumpExposes } from '@proto.ui/prototypes-base/message-scroller';
import jumpProto from './jump.proto';
import type { ShadcnMessageScrollerJumpProps } from './jump.proto';

export * from './message-scroller.proto';
export type { ShadcnMessageScrollerJumpSize } from './visual';
export type { ShadcnMessageScrollerJumpProps };

export const messageScrollerJump: Prototype<
  ShadcnMessageScrollerJumpProps,
  MessageScrollerJumpExposes
> = jumpProto as unknown as Prototype<
  ShadcnMessageScrollerJumpProps,
  MessageScrollerJumpExposes
>;
export { messageScrollerJump as shadcnMessageScrollerJump };
