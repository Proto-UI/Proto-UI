import type { ObservedStateHandle } from '@proto.ui/core';
import type {
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
import type {
  ActionHandle,
  DerivedHandle,
  EventHandle,
  Focusable,
  StateHandle,
} from '@proto.ui/core/authoring';
import type { TabsActivationMode, TabsDirection, TabsOrientation } from './shared';

export interface TabsRootProps {
  value?: string;
  defaultValue?: string;
  orientation?: TabsOrientation;
  activationMode?: TabsActivationMode;
}
export interface TabsRootHookResult {
  readonly value: StateHandle<string>;
  readonly orientation: DerivedHandle<TabsOrientation>;
  readonly valueChange: EventHandle<{ value: string }>;
}
export type TabsRootExposes = {
  value: ExposeState<string>;
  valueChange: ExposeEvent<{ value: string }>;
};
export type TabsRootStateHandles = { value: State<string> };
export type TabsRootAsHookContract = {
  state: TabsRootStateHandles;
  event: { valueChange: { value: string } };
};

export interface TabsListProps {
  orientation?: TabsOrientation;
  loop?: boolean;
  /** A held drag takes the mark along and selects on release. It needs triggers of equal size. */
  draggable?: boolean;
  direction?: TabsDirection;
  a11yLabel?: string;
}
export interface TabsListHookResult {
  readonly orientation: StateHandle<'horizontal' | 'vertical'>;
  readonly direction: StateHandle<TabsDirection>;
  readonly held: StateHandle<boolean>;
  readonly dragging: StateHandle<boolean>;
  /** What an omitted `draggable` means. Only for a layout with triggers of equal size. */
  readonly dragsByDefault: StateHandle<boolean>;
  readonly focusFirst: ActionHandle<[], void>;
  readonly focusLast: ActionHandle<[], void>;
  readonly focusNext: ActionHandle<[], void>;
  readonly focusPrev: ActionHandle<[], void>;
  readonly focusSelected: ActionHandle<[], void>;
}
export type TabsListExposes = {
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  focusNext: ExposeMethod<() => void>;
  focusPrev: ExposeMethod<() => void>;
  focusSelected: ExposeMethod<() => void>;
};
export type TabsListStateHandles = {};
export type TabsListAsHookContract = {};

export interface TabsTriggerProps {
  value?: string;
  disabled?: boolean;
}
export interface TabsTriggerHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly selected: StateHandle<boolean>;
  /** The mark is at this trigger: under a hand the nearest one, else the selected one. */
  readonly marked: DerivedHandle<boolean>;
  /** A hand holds the mark at this trigger. */
  readonly underHand: DerivedHandle<boolean>;
  readonly focusSelf: Focusable['focusSelf'];
  readonly click: EventHandle<void>;
}
export type TabsTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  selected: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  click: ExposeEvent<void>;
};
export type TabsTriggerStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, TabsTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, TabsTriggerProps>;
  pressed: State<boolean>;
  selected: State<boolean>;
};
export type TabsTriggerAsHookContract = { state: TabsTriggerStateHandles; event: { click: void } };

export interface TabsContentProps {
  value?: string;
  keepMounted?: boolean;
}
export interface TabsContentHookResult {
  readonly current: StateHandle<boolean>;
  readonly hidden: StateHandle<boolean>;
}
export type TabsContentExposes = { current: ExposeState<boolean>; hidden: ExposeState<boolean> };
export type TabsContentStateHandles = { current: State<boolean>; hidden: State<boolean> };
export type TabsContentAsHookContract = { state: TabsContentStateHandles };

export interface TabsIndicatorProps {}
export interface TabsIndicatorHookResult {
  readonly value: StateHandle<string>;
  readonly activeValue: StateHandle<string>;
  readonly orientation: StateHandle<TabsOrientation>;
  readonly offset: StateHandle<number>;
  readonly extent: StateHandle<number>;
  readonly placed: StateHandle<boolean>;
  /** Whether it goes to its place by a choice, and not because it or the triggers are new. */
  readonly moved: StateHandle<boolean>;
  readonly held: StateHandle<boolean>;
  readonly dragging: StateHandle<boolean>;
  readonly direction: StateHandle<TabsDirection>;
}
export type TabsIndicatorExposes = {
  value: ExposeState<string>;
  activeValue: ExposeState<string>;
  orientation: ExposeState<string>;
  offset: ExposeState<number>;
  extent: ExposeState<number>;
  placed: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
};
export type TabsIndicatorStateHandles = {
  value: State<string>;
  activeValue: State<string>;
  orientation: State<string>;
  offset: State<number>;
  extent: State<number>;
  placed: State<boolean>;
  moved: State<boolean>;
  held: State<boolean>;
  dragging: State<boolean>;
  direction: State<TabsDirection>;
};
export type TabsIndicatorAsHookContract = { state: TabsIndicatorStateHandles };
