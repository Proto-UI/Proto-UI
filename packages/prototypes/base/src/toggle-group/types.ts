import type {
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  ObservedStateHandle,
  State,
} from '@proto.ui/core';
import type { ActionHandle, Focusable, StateHandle } from '@proto.ui/core/authoring';
import type { ToggleGroupDirection, ToggleGroupOrientation } from './shared';

export interface ToggleGroupRootProps {
  value?: readonly string[];
  defaultValue?: readonly string[];
  multiple?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  orientation?: ToggleGroupOrientation;
  /** Lays a row out from the left or from the right. */
  direction?: ToggleGroupDirection;
  /** In a single group, the selected item stays selected when it is chosen again. */
  disallowEmptySelection?: boolean;
  loop?: boolean;
  a11yLabel?: string;
}

export type ToggleGroupRootExposes = {
  value: ExposeState<readonly string[]>;
  disabled: ExposeState<boolean>;
  count: ExposeState<number>;
  getValue: ExposeMethod<() => readonly string[]>;
  requestToggle: ExposeMethod<(value: string) => boolean>;
  setCurrent: ExposeMethod<(id: string) => void>;
  reconcileSelection: ExposeMethod<() => void>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  valueChange: ExposeEvent<{ value: readonly string[] }>;
};

export interface ToggleGroupRootHookResult {
  readonly value: StateHandle<string[]>;
  readonly disabled: StateHandle<boolean>;
  readonly orientation: StateHandle<ToggleGroupOrientation>;
  readonly direction: StateHandle<ToggleGroupDirection>;
  readonly dragging: StateHandle<boolean>;
  /** What an omitted disallowEmptySelection means. A family may set it. */
  readonly keepsSelectionByDefault: StateHandle<boolean>;
  readonly count: StateHandle<number>;
  readonly setCurrent: ActionHandle<[string], void>;
  readonly requestToggle: ActionHandle<[string], boolean>;
}

export type ToggleGroupRootAsHookContract = {
  state: { disabled: State<boolean>; orientation: State<string> };
};

/** Independent accessible naming uses Adapter InstanceAssociations.controlLabel, outside portable Props. */
export interface ToggleGroupItemProps {
  value: string;
  disabled?: boolean;
}

export type ToggleGroupItemExposes = {
  active: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  value: ExposeState<string>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};

export interface ToggleGroupItemHookResult {
  readonly active: StateHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
}

export type ToggleGroupItemAsHookContract = {
  state: {
    active: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, ToggleGroupItemProps>;
    focusVisible: ObservedStateHandle<boolean, ToggleGroupItemProps>;
  };
};

export type ToggleGroupIndicatorProps = Record<string, never>;

/** Where the selected item is, in percent of the group. */
export type ToggleGroupIndicatorExposes = {
  offset: ExposeState<number>;
  extent: ExposeState<number>;
  placed: ExposeState<boolean>;
  dragging: ExposeState<boolean>;
};

export interface ToggleGroupIndicatorHookResult {
  readonly offset: StateHandle<number>;
  /** Exactly one item is selected, so there is something to mark. */
  readonly placed: StateHandle<boolean>;
  /** The last change was a choice, so the mark goes there instead of appearing there. */
  readonly moved: StateHandle<boolean>;
  readonly orientation: StateHandle<ToggleGroupOrientation>;
  readonly direction: StateHandle<ToggleGroupDirection>;
  /** A hand has the mark, and offset follows it. */
  readonly dragging: StateHandle<boolean>;
}
