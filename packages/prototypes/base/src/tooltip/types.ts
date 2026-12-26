import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { TransitionState } from '../transition/types';

export type TooltipSide = 'top' | 'right' | 'bottom' | 'left';
export type TooltipAlign = 'start' | 'center' | 'end';

export interface TooltipGroupProps {
  openDelay?: number;
  closeDelay?: number;
  skipDelay?: number;
}

export type TooltipGroupExposes = {};
export type TooltipGroupAsHookContract = {};

export interface TooltipRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  openDelay?: number;
  closeDelay?: number;
}

export type TooltipRootExposes = {
  open: ExposeState<boolean>;
  openTooltip: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  openChange: ExposeEvent<{ open: boolean; reason: string | null }>;
};

export type TooltipRootStateHandles = { open: State<boolean> };
export type TooltipRootAsHookContract = { state: TooltipRootStateHandles };

/** Standalone Trigger and same-node useTooltipTrigger share disabled input; the latter preserves the command focus owner. */
export interface TooltipTriggerProps {
  disabled?: boolean;
}

export type TooltipTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type TooltipTriggerStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, TooltipTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, TooltipTriggerProps>;
};
export type TooltipTriggerAsHookContract = { state: TooltipTriggerStateHandles };

export type TooltipContentProps = {
  side?: TooltipSide;
  align?: TooltipAlign;
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
  /** Lets a panel that is open from the start enter as well. */
  appear?: boolean;
  /** How long the panel enters and leaves, in milliseconds. */
  enterDuration?: number;
  leaveDuration?: number;
};

export type TooltipContentExposes = {
  open: ExposeState<boolean>;
  transitionState: ExposeState<TransitionState>;
  isPresent: ExposeState<boolean>;
  beforeEnter: ExposeEvent<void>;
  afterEnter: ExposeEvent<void>;
  beforeLeave: ExposeEvent<void>;
  afterLeave: ExposeEvent<void>;
};

export type TooltipContentAsHookContract = {};
