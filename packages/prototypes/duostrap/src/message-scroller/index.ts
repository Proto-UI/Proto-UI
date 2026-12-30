import type { Prototype } from '@proto.ui/core';
import type {
  MessageScrollerRootExposes,
  MessageScrollerRootProps,
  MessageScrollerViewportExposes,
  MessageScrollerViewportProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpProps,
} from '@proto.ui/prototypes-base/message-scroller';
import {
  messageScrollerRoot as messageScrollerRootProto,
  messageScrollerViewport as messageScrollerViewportProto,
} from './message-scroller.proto';
import jumpProto from './jump.proto';

export const messageScrollerRoot: Prototype<
  MessageScrollerRootProps,
  MessageScrollerRootExposes
> = messageScrollerRootProto as unknown as Prototype<
  MessageScrollerRootProps,
  MessageScrollerRootExposes
>;
export { messageScrollerRoot as duostrapMessageScrollerRoot };
export const messageScrollerViewport: Prototype<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes
> = messageScrollerViewportProto as unknown as Prototype<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes
>;
export { messageScrollerViewport as duostrapMessageScrollerViewport };
export const messageScrollerJump: Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
> = jumpProto as unknown as Prototype<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes
>;
export { messageScrollerJump as duostrapMessageScrollerJump };
export type * from '@proto.ui/prototypes-base/message-scroller';
