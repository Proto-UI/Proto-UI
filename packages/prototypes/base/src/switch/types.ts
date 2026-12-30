import type { ObservedStateHandle } from '@proto.ui/core';
import type {
  ActionHandle,
  EventHandle,
  Focusable,
  FocusRequestOptions,
  StateHandle,
} from '@proto.ui/core/authoring';
import type { ExposeEvent, ExposeMethod, ExposeState, State } from '@proto.ui/core';

export interface SwitchRootProps {
  checked?: boolean;
  defaultChecked?: boolean;
  disabled?: boolean;
  /** The thumb follows a held drag along the track. On unless set to false. */
  draggable?: boolean;
  direction?: 'ltr' | 'rtl';
}
export interface SwitchRootHookResult {
  readonly checked: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly percentage: StateHandle<number>;
  readonly dragging: StateHandle<boolean>;
  readonly focusSelf: Focusable['focusSelf'];
  readonly checkedChange: EventHandle<{ checked: boolean }>;
  readonly resetChecked: ActionHandle<[], boolean>;
  readonly draggable: StateHandle<boolean>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
}
export type SwitchRootExposes = {
  checked: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  percentage: ExposeState<number>;
  dragging: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  checkedChange: ExposeEvent<{ checked: boolean }>;
};
export type SwitchRootStateHandles = {
  checked: State<boolean>;
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, SwitchRootProps>;
  focusVisible: ObservedStateHandle<boolean, SwitchRootProps>;
  pressed: State<boolean>;
  percentage: State<number>;
  dragging: State<boolean>;
  draggable: State<boolean>;
  direction: State<string>;
};
export type SwitchRootAsHookContract = {
  state: SwitchRootStateHandles;
  event: { checkedChange: { checked: boolean } };
};

export interface SwitchThumbProps {}
export interface SwitchThumbHookResult {
  readonly checked: StateHandle<boolean>;
  readonly percentage: StateHandle<number>;
  readonly pressed: StateHandle<boolean>;
  readonly dragging: StateHandle<boolean>;
  readonly isChecked: ActionHandle<[], boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly draggable: StateHandle<boolean>;
  readonly direction: StateHandle<'ltr' | 'rtl'>;
}
export type SwitchThumbExposes = {
  checked: ExposeState<boolean>;
  percentage: ExposeState<number>;
  dragging: ExposeState<boolean>;
  isChecked: ExposeMethod<() => boolean | null>;
};
export type SwitchThumbStateHandles = {
  checked: State<boolean>;
  percentage: State<number>;
  pressed: State<boolean>;
  dragging: State<boolean>;
  draggable: State<boolean>;
  direction: State<string>;
  disabled: State<boolean>;
};
export type SwitchThumbAsHookContract = { state: SwitchThumbStateHandles };
