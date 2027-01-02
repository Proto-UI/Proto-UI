import type { AsHookCaller, createContextKey, Prototype } from '@proto.ui/core';
import messageScrollerRootProto, { asMessageScrollerRoot } from './root.proto';
import messageScrollerViewportProto, { asMessageScrollerViewport } from './viewport.proto';
import messageScrollerJumpProto, {
  asMessageScrollerJump as asMessageScrollerJumpProto,
} from './jump.proto';
import {
  MESSAGE_SCROLLER_CONTEXT as AUTHORING_MESSAGE_SCROLLER_CONTEXT,
  type MessageScrollerContext,
} from './authoring';
import type {
  MessageScrollerJumpAsHookContract,
  MessageScrollerJumpExposes,
  MessageScrollerJumpProps,
  MessageScrollerRootExposes,
  MessageScrollerRootProps,
  MessageScrollerViewportExposes,
  MessageScrollerViewportProps,
} from './types';

export type * from './types';
export * from './reading.proto';
export * from './reading-plan';
export type { MessageScrollerJumpHookResult } from './jump.proto';
export { MESSAGE_SCROLLER_FAMILY, type MessageScrollerContext } from './authoring';
export const MESSAGE_SCROLLER_CONTEXT = AUTHORING_MESSAGE_SCROLLER_CONTEXT as unknown as ReturnType<
  typeof createContextKey<MessageScrollerContext>
>;
export { asMessageScrollerRoot, asMessageScrollerViewport };
export const messageScrollerRoot: Prototype<MessageScrollerRootProps, MessageScrollerRootExposes> =
  messageScrollerRootProto as unknown as Prototype<
    MessageScrollerRootProps,
    MessageScrollerRootExposes
  >;
export const messageScrollerViewport: Prototype<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes
> = messageScrollerViewportProto as unknown as Prototype<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes
>;

export const asMessageScrollerJump: AsHookCaller<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract
> = asMessageScrollerJumpProto as unknown as AsHookCaller<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract
>;
export const messageScrollerJump: Prototype<MessageScrollerJumpProps, MessageScrollerJumpExposes> =
  messageScrollerJumpProto as unknown as Prototype<
    MessageScrollerJumpProps,
    MessageScrollerJumpExposes
  >;
