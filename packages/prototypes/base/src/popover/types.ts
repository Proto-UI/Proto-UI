import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { TransitionState } from '../transition/types';
import type { PopoverOpenFocusReason } from './authoring';

export interface PopoverRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  a11yLabel?: string;
}

export type PopoverRootExposes = {
  open: ExposeState<boolean>;
  openPopover: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  /** The request channel of the other parts. */
  request: ExposeMethod<
    (open: boolean, reason: string, focusReason: PopoverOpenFocusReason) => void
  >;

  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: PopoverOpenFocusReason;
  }>;
};

export type PopoverRootStateHandles = {
  open: State<boolean>;
};

export type PopoverRootAsHookContract = {
  state: PopoverRootStateHandles;
};

export interface PopoverTriggerProps {
  disabled?: boolean;
}

export type PopoverTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type PopoverTriggerAsHookContract = {
  state: PopoverCommandStateHandles;
};

export type PopoverCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, PopoverTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, PopoverTriggerProps>;
  pressed: State<boolean>;
};

export type PopoverContentProps = {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  /** Lets a panel that is open from the start enter as well. */
  appear?: boolean;
  /** How long the panel enters and leaves, in milliseconds. */
  enterDuration?: number;
  leaveDuration?: number;
};

export type PopoverContentExposes = {
  open: ExposeState<boolean>;
  transitionState: ExposeState<TransitionState>;
  isPresent: ExposeState<boolean>;
  beforeEnter: ExposeEvent<void>;
  afterEnter: ExposeEvent<void>;
  beforeLeave: ExposeEvent<void>;
  afterLeave: ExposeEvent<void>;
};

export type PopoverContentAsHookContract = {};

export interface PopoverTitleProps {}

export type PopoverTitleExposes = {};

export type PopoverTitleAsHookContract = {};

export interface PopoverDescriptionProps {}

export type PopoverDescriptionExposes = {};

export type PopoverDescriptionAsHookContract = {};

export interface PopoverCloseProps {
  disabled?: boolean;
}

export type PopoverCloseExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type PopoverCloseAsHookContract = {
  state: PopoverCommandStateHandles;
};
