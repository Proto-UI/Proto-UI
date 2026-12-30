import type { FocusRequestOptions } from '@proto.ui/core/authoring';
// 以下类型仅描述既有调用方读取的公开状态、方法和事件。
import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { TransitionProps, TransitionExposes } from '../transition/types';

import type { SearchCompletionMode, SearchCompletionTarget, SearchTriggerProps } from './authoring';
export type { SearchCompletionMode, SearchCompletionTarget, SearchTriggerProps } from './authoring';

export interface SearchRootProps {
  value?: string;
  defaultValue?: string;
  inputValue?: string;
  defaultInputValue?: string;
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  filter?: boolean;
  loop?: boolean;
  a11yLabel?: string;
}
export type SearchRootExposes = {
  value: ExposeState<string>;
  inputValue: ExposeState<string>;
  open: ExposeState<boolean>;
  visibleCount: ExposeState<number>;
  openPopup: ExposeMethod<() => void>;
  close: ExposeMethod<() => void>;
  setInputValue: ExposeMethod<(value: string, composing?: boolean) => void>;
  select: ExposeMethod<(value: string, reason?: string) => boolean>;
  __navigate: ExposeMethod<(direction: string) => void>;
  __refresh: ExposeMethod<() => void>;
  __activate: ExposeMethod<(id: string) => void>;
  valueChange: ExposeEvent<{ value: string; textValue: string; reason: string }>;
  inputValueChange: ExposeEvent<{ value: string; composing: boolean }>;
  openChange: ExposeEvent<{ open: boolean; reason: string }>;
  execute: ExposeEvent<{ value: string; textValue: string; reason: string }>;
};
export type SearchRootAsHookContract = {
  state: {
    value: State<string>;
    inputValue: State<string>;
    open: State<boolean>;
    visibleCount: State<number>;
  };
};

export interface AutocompleteRootProps extends SearchRootProps {
  completionMode?: SearchCompletionMode;
  completionTarget?: SearchCompletionTarget;
  completionDelimiter?: string;
  completionPrefix?: string;
}
export type AutocompleteRootExposes = Omit<SearchRootExposes, 'valueChange'> & {
  completionQuery: ExposeState<string>;
  activeCompletion: ExposeState<string>;
  completionPreview: ExposeState<string>;
  valueChange: ExposeEvent<{
    value: string;
    textValue: string;
    completionText: string;
    reason: string;
  }>;
};
export type AutocompleteRootAsHookContract = {
  state: SearchRootAsHookContract['state'] & {
    completionQuery: State<string>;
    activeCompletion: State<string>;
    completionPreview: State<string>;
  };
};

export type ComboboxValuesChangeDetail = {
  values: readonly string[];
  value: string;
  action: 'add' | 'remove' | 'clear';
  reason: string;
};
export interface ComboboxRootProps extends SearchRootProps {
  multiple?: boolean;
  values?: readonly string[];
  defaultValues?: readonly string[];
}
export type ComboboxRootExposes = SearchRootExposes & {
  selectedCount: ExposeState<number>;
  getValues: ExposeMethod<() => readonly string[]>;
  toggleValue: ExposeMethod<(value: string, reason?: string) => boolean>;
  removeValue: ExposeMethod<(value: string, reason?: string) => boolean>;
  clearValues: ExposeMethod<(reason?: string) => boolean>;
  valuesChange: ExposeEvent<ComboboxValuesChangeDetail>;
};
export type ComboboxRootAsHookContract = {
  state: SearchRootAsHookContract['state'] & {
    selectedCount: State<number>;
  };
};

export interface ComboboxChipsProps {
  a11yLabel?: string;
}
export type ComboboxChipsExposes = {
  count: ExposeState<number>;
};
export type ComboboxChipsAsHookContract = {
  state: { count: State<number> };
};

export interface ComboboxChipProps {
  value: string;
  disabled?: boolean;
}
export type ComboboxChipExposes = {
  selected: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  remove: ExposeMethod<() => boolean>;
};
export type ComboboxChipAsHookContract = {
  state: { selected: State<boolean>; disabled: State<boolean> };
};

export interface ComboboxChipRemoveProps {
  a11yLabel?: string;
  disabled?: boolean;
}
export type ComboboxChipRemoveExposes = {
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
};
export type ComboboxChipRemoveAsHookContract = {
  state: {
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, ComboboxChipRemoveProps>;
    focusVisible: ObservedStateHandle<boolean, ComboboxChipRemoveProps>;
  };
};

export interface CommandRootProps extends SearchRootProps {
  activeValue?: string;
  defaultActiveValue?: string;
}
export type CommandRootExposes = SearchRootExposes & {
  activeValue: ExposeState<string>;
  setActiveValue: ExposeMethod<(value: string, reason?: string) => boolean>;
  activeValueChange: ExposeEvent<{ value: string; reason: string }>;
};
export type CommandRootAsHookContract = {
  state: SearchRootAsHookContract['state'] & {
    activeValue: State<string>;
  };
};

export interface SearchInputProps {
  placeholder?: string;
  a11yLabel?: string;
  name?: string;
}
export type SearchInputExposes = {
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  composing: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type SearchInputAsHookContract = {
  state: {
    focused: ObservedStateHandle<boolean, SearchInputProps>;
    focusVisible: ObservedStateHandle<boolean, SearchInputProps>;
    composing: State<boolean>;
    disabled: State<boolean>;
  };
};

export interface AutocompleteTextareaProps extends SearchInputProps {
  rows?: number;
  wrap?: 'soft' | 'hard';
}
export type AutocompleteTextareaExposes = SearchInputExposes;
export type AutocompleteTextareaAsHookContract = {
  state: {
    focused: ObservedStateHandle<boolean, AutocompleteTextareaProps>;
    focusVisible: ObservedStateHandle<boolean, AutocompleteTextareaProps>;
    composing: State<boolean>;
    disabled: State<boolean>;
  };
};

export type SearchContentProps = TransitionProps & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  collisionPadding?: number;
};
export type SearchContentExposes = TransitionExposes & {
  open: ExposeState<boolean>;
  __revealActive: ExposeMethod<(id: string) => void>;
};
export type SearchContentAsHookContract = { state: { open: State<boolean> } };

export interface SearchItemProps {
  value: string;
  textValue?: string;
  keywords?: string;
  disabled?: boolean;
}
export interface AutocompleteItemProps extends SearchItemProps {
  completionText?: string;
}
export type SearchItemExposes = {
  selected: ExposeState<boolean>;
  active: ExposeState<boolean>;
  visible: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  select: ExposeEvent<{ value: string }>;
};
export type SearchItemAsHookContract = {
  state: {
    selected: State<boolean>;
    active: State<boolean>;
    visible: State<boolean>;
    disabled: State<boolean>;
  };
};

export interface SearchEmptyProps {}
export type SearchEmptyExposes = { visible: ExposeState<boolean> };
export type SearchEmptyAsHookContract = { state: { visible: State<boolean> } };

export type SearchTriggerExposes = {
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
};
export type SearchTriggerAsHookContract = {
  state: {
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, SearchTriggerProps>;
    focusVisible: ObservedStateHandle<boolean, SearchTriggerProps>;
  };
};

export type SearchGroupProps = {};
export type SearchGroupExposes = { visible: ExposeState<boolean> };
export type SearchGroupAsHookContract = { state: { visible: State<boolean> } };

export type SearchLabelProps = {};
export type SearchLabelExposes = {};
export type SearchLabelAsHookContract = {};

export type SearchSeparatorProps = {};
export type SearchSeparatorExposes = {};
export type SearchSeparatorAsHookContract = {};
