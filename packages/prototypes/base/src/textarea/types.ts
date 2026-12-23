import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
import type { Option } from '@proto.ui/core/authoring';

export interface TextareaRootProps {
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  name?: string;
  autoComplete?: string;
  minLength?: number;
  maxLength?: number;
  wrap?: 'soft' | 'hard';
  ariaLabel?: string;
  labelledBy?: string;
  describedBy?: string;
}

export type TextareaValueChangeDetail = Readonly<{
  value: string;
  composing: boolean;
  data: Option<string>;
  inputType: Option<string>;
}>;

export type TextareaChangeDetail = Readonly<{
  value: string;
}>;

export type TextareaCompositionDetail = Readonly<{
  value: string;
  data: Option<string>;
}>;

export type TextareaRootExposes = {
  value: ExposeState<string>;
  disabled: ExposeState<boolean>;
  readOnly: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  composing: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  blurSelf: ExposeMethod<() => void>;
  resetValue: ExposeMethod<() => boolean>;
  valueChange: ExposeEvent<TextareaValueChangeDetail>;
  change: ExposeEvent<TextareaChangeDetail>;
  compositionStart: ExposeEvent<TextareaCompositionDetail>;
  compositionUpdate: ExposeEvent<TextareaCompositionDetail>;
  compositionEnd: ExposeEvent<TextareaCompositionDetail>;
};

export type TextareaRootStateHandles = {
  value: State<string>;
  disabled: State<boolean>;
  readOnly: State<boolean>;
  focused: ObservedStateHandle<boolean, TextareaRootProps>;
  focusVisible: ObservedStateHandle<boolean, TextareaRootProps>;
  composing: State<boolean>;
};

export type TextareaRootAsHookContract = {
  state: TextareaRootStateHandles;
  event: {
    valueChange: TextareaValueChangeDetail;
    change: TextareaChangeDetail;
    compositionStart: TextareaCompositionDetail;
    compositionUpdate: TextareaCompositionDetail;
    compositionEnd: TextareaCompositionDetail;
  };
};
