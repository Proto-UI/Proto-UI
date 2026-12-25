import type { AsHookCaller, Prototype } from '@proto.ui/core';
import messageScrollerJumpProto, {
  asMessageScrollerJump as asMessageScrollerJumpProto,
} from './jump.proto';
import type {
  MessageScrollerJumpAsHookContract,
  MessageScrollerJumpExposes,
  MessageScrollerJumpProps,
} from './types';

export * from './message-scroller.proto';
export * from './reading.proto';
export * from './reading-plan';
export type { MessageScrollerJumpHookResult } from './jump.proto';

export const asMessageScrollerJump: AsHookCaller<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract
> = asMessageScrollerJumpProto as unknown as AsHookCaller<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract
>;
export const messageScrollerJump: Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
> = messageScrollerJumpProto as unknown as Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
>;
