import type {
  ObservedStateHandle,
  ExposeState,
  ExposeEvent,
  ExposeMethod,
  State,
  FocusRequestOptions,
} from '@proto.ui/core';
import type { ActionHandle, EventHandle, Focusable, StateHandle } from '@proto.ui/core/authoring';
import type { ToolbarOrientation } from './shared';

export interface ToolbarRootProps {
  disabled?: boolean;
  orientation?: ToolbarOrientation;
  loop?: boolean;
  a11yLabel?: string;
}
export interface ToolbarRootHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly orientation: StateHandle<ToolbarOrientation>;
  readonly setCurrent: ActionHandle<[string], void>;
  readonly focusFirst: ActionHandle<[], void>;
  readonly focusLast: ActionHandle<[], void>;
}
export type ToolbarRootExposes = {
  disabled: ExposeState<boolean>;
  setCurrent: ExposeMethod<(id: string) => void>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
};
export type ToolbarRootAsHookContract = {
  state: { disabled: State<boolean>; orientation: State<string> };
};
export interface ToolbarButtonProps {
  disabled?: boolean;
  value?: string;
}
export interface ToolbarButtonHookResult {
  readonly disabled: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly focusSelf: Focusable['focusSelf'];
  readonly action: EventHandle<{ value: string }>;
}
export type ToolbarButtonExposes = {
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  action: ExposeEvent<{ value: string }>;
};
export type ToolbarButtonAsHookContract = {
  state: {
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, ToolbarButtonProps>;
    focusVisible: ObservedStateHandle<boolean, ToolbarButtonProps>;
  };
};
export interface ToolbarSeparatorProps {}
export interface ToolbarSeparatorHookResult {
  readonly orientation: StateHandle<ToolbarOrientation>;
}
export type ToolbarSeparatorExposes = {};
export type ToolbarSeparatorAsHookContract = { state: { orientation: State<string> } };
