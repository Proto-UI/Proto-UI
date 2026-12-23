import type { ObservedStateHandle } from '@proto.ui/core';
import type {
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
import type { ActionHandle, EventHandle, Focusable, StateHandle } from '@proto.ui/core/authoring';
import type { CollapsibleOpenReason } from './shared';
import type { TransitionHandles } from '../transition/types';

export interface CollapsibleRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
}
export interface CollapsibleRootHookResult {
  readonly open: StateHandle<boolean>;
  readonly openCollapsible: ActionHandle<[], void>;
  readonly close: ActionHandle<[], void>;
  readonly toggle: ActionHandle<[], void>;
  readonly openChange: EventHandle<{ open: boolean; reason: CollapsibleOpenReason }>;
  readonly getState?: never;
  readonly getAsHookHandle?: (name: string) => { getState?: (key: string) => any } | undefined;
}
export type CollapsibleRootExposes = {
  open: ExposeState<boolean>;
  openCollapsible: ExposeMethod<(reason?: CollapsibleOpenReason) => void>;
  close: ExposeMethod<(reason?: CollapsibleOpenReason) => void>;
  toggle: ExposeMethod<(reason?: CollapsibleOpenReason) => void>;
  openChange: ExposeEvent<{ open: boolean; reason: CollapsibleOpenReason }>;
};
export type CollapsibleRootStateHandles = { open: State<boolean> };
export type CollapsibleRootAsHookContract = {
  state: { open: State<boolean> };
};

export interface CollapsibleTriggerProps {
  disabled?: boolean;
}
export interface CollapsibleTriggerHookResult {
  readonly expanded: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
}
export type CollapsibleTriggerExposes = {
  expanded: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type CollapsibleTriggerStateHandles = {
  expanded: State<boolean>;
  disabled: State<boolean>;
  hovered: State<boolean>;
  pressed: State<boolean>;
  focused: ObservedStateHandle<boolean, CollapsibleTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, CollapsibleTriggerProps>;
};
export type CollapsibleTriggerAsHookContract = { state: CollapsibleTriggerStateHandles };

export interface CollapsibleContentProps {
  keepMounted?: boolean;
}
export interface CollapsibleContentHookResult {
  readonly open: StateHandle<boolean>;
  readonly hidden: StateHandle<boolean>;
}
export type CollapsibleContentExposes = {
  open: ExposeState<boolean>;
  hidden: ExposeState<boolean>;
  bindPresence: ExposeMethod<(transition: TransitionHandles) => void>;
};
export type CollapsibleContentStateHandles = { open: State<boolean>; hidden: State<boolean> };
export type CollapsibleContentAsHookContract = { state: CollapsibleContentStateHandles };
export type CollapsibleContentHandles = CollapsibleContentHookResult & {
  bindPresence: (transition: TransitionHandles) => void;
};
