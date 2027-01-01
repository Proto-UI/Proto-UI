import type { ExposeMethod, ExposeState, State } from '@proto.ui/core';
import type { Focusable, StateHandle } from '@proto.ui/core/authoring';
import type { asButton, ButtonExposes, ButtonProps } from '../button';
import type { ScrollAreaViewportExposes } from '../scroll-area';

export interface MessageScrollerRootProps {
  newContentCount?: number;
  a11yLabel?: string;
}
export type MessageScrollerViewportProps = Record<string, never>;
export type MessageScrollerJumpProps = ButtonProps;
export type MessageScrollerRootExposes = Record<string, never>;
export type MessageScrollerViewportExposes = ScrollAreaViewportExposes & {
  atEnd: ExposeState<boolean>;
  following: ExposeState<boolean>;
  jumpToEnd: ExposeMethod<() => void>;
  pauseFollowing: ExposeMethod<() => void>;
};
export type MessageScrollerJumpExposes = ButtonExposes & {
  atEnd: ExposeState<boolean>;
  newContentCount: ExposeState<number>;
};
export type MessageScrollerJumpAsHookContract = {
  state: { atEnd: State<boolean>; newContentCount: State<number> };
  asHooks: { 'as-button': ReturnType<typeof asButton> };
};

/** The facts of a part that a skin reads. */
export type MessageScrollerRootHookResult = {
  readonly atEnd: StateHandle<boolean>;
  readonly following: StateHandle<boolean>;
};
export type MessageScrollerViewportHookResult = {
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
};
