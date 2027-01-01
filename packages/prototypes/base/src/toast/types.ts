import type {
  ObservedStateHandle,
  ExposeState,
  ExposeMethod,
  ExposeEvent,
  State,
} from '@proto.ui/core';
import type { TransitionProps, TransitionExposes, TransitionHandles } from '../transition/types';

export type ToastPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type ToastType = 'default' | 'success' | 'info' | 'warning' | 'error' | 'loading';

export type ToastSwipeDirection = 'right' | 'left' | 'up' | 'down' | 'none';

export type ToastStackTier = 'front' | 'second' | 'third' | 'back' | 'overflow';

export interface ToastViewportProps {
  a11yLabel?: string;
  hotkey?: string;
  position?: ToastPosition;
  expand?: boolean;
  visibleToasts?: number;
  duration?: number;
  swipeDirection?: ToastSwipeDirection;
  /** Inter-card stack gap in CSS pixels. Defaults to 14. */
  gap?: number;
}

export type ToastViewportExposes = {
  focusFirst: ExposeMethod<() => void>;
  pauseAll: ExposeMethod<() => void>;
  resumeAll: ExposeMethod<() => void>;
  dismissAll: ExposeMethod<(reason?: string) => void>;
  setExpanded: ExposeMethod<(next: boolean) => void>;
  toggleExpanded: ExposeMethod<() => void>;
  position: ExposeState<ToastPosition>;
  expanded: ExposeState<boolean>;
  paused: ExposeState<boolean>;
  hasOpen: ExposeState<boolean>;
  /** Natural layout height in CSS pixels of the newest (front) visible toast. */
  frontHeight: ExposeState<number>;
  /** Stack extent in CSS pixels: expanded sums every visible card; collapsed exposes the front card plus gaps. */
  stackHeight: ExposeState<number>;
};

export type ToastViewportAsHookContract = {
  state: {
    position: State<ToastPosition>;
    expanded: State<boolean>;
    paused: State<boolean>;
    hasOpen: State<boolean>;
    frontHeight: State<number>;
    stackHeight: State<number>;
  };
};

export interface ToastRootProps extends TransitionProps {
  duration?: number;
  paused?: boolean;
  politeness?: 'polite' | 'assertive';
  type?: ToastType;
  dismissible?: boolean;
  position?: ToastPosition;
  /** When false, limited toasts stay in layout so styled roots can fade them. Defaults to true. */
  hideOverflow?: boolean;
}

export type ToastRootExposes = Pick<
  TransitionExposes,
  'beforeEnter' | 'afterEnter' | 'beforeLeave' | 'afterLeave' | 'transitionState' | 'isPresent'
> & {
  __setFocused: ExposeMethod<(id: string, focused: boolean) => void>;
  open: ExposeState<boolean>;
  paused: ExposeState<boolean>;
  type: ExposeState<ToastType>;
  dismissible: ExposeState<boolean>;
  position: ExposeState<ToastPosition>;
  expanded: ExposeState<boolean>;
  stackTier: ExposeState<ToastStackTier>;
  /** Zero-based opening chronology, newest first; -1 while outside the open stack. */
  stackIndex: ExposeState<number>;
  /** Accumulated pixel offset contributed by every earlier card and gap; 0 for the front card or closed. */
  stackOffset: ExposeState<number>;
  /** Natural layout height in CSS pixels of the front open toast; 0 when empty. */
  frontHeight: ExposeState<number>;
  /** Natural layout height in CSS pixels of this toast; 0 while closed or unmeasured. */
  cardHeight: ExposeState<number>;
  /** Live signed swipe displacement in CSS pixels along the configured dismiss direction. */
  swipeOffset: ExposeState<number>;
  /** True for the active drag gesture from start/move until end/cancel. */
  swiping: ExposeState<boolean>;
  /** Outside the configured visible window, without closing or restarting its timer. */
  limited: ExposeState<boolean>;
  openToast: ExposeMethod<() => void>;
  close: ExposeMethod<(reason?: string) => void>;
  pause: ExposeMethod<() => void>;
  resume: ExposeMethod<() => void>;
  openChange: ExposeEvent<{ open: boolean; reason: string }>;
};

export type ToastRootAsHookContract = {
  state: {
    open: State<boolean>;
    paused: State<boolean>;
    type: State<ToastType>;
    dismissible: State<boolean>;
    position: State<ToastPosition>;
    expanded: State<boolean>;
    stackTier: State<ToastStackTier>;
    stackIndex: State<number>;
    stackOffset: State<number>;
    frontHeight: State<number>;
    cardHeight: State<number>;
    swipeOffset: State<number>;
    swiping: State<boolean>;
    limited: State<boolean>;
  };
  asHooks: {
    asTransition: Pick<TransitionHandles, 'configure' | 'transitionState' | 'isPresent'>;
  };
};

export interface ToastTitleProps {}
export interface ToastDescriptionProps {}
export type ToastTitleExposes = {};
export type ToastDescriptionExposes = {};
export type ToastTitleAsHookContract = {};
export type ToastDescriptionAsHookContract = {};

export interface ToastCloseProps {
  disabled?: boolean;
}

export interface ToastActionProps extends ToastCloseProps {
  a11yLabel?: string;
  keepOpen?: boolean;
}

export type ToastCloseExposes = {
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
};

export type ToastActionExposes = ToastCloseExposes & { action: ExposeEvent<void> };

export type ToastCloseAsHookContract = {
  state: {
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, ToastCloseProps>;
    focusVisible: ObservedStateHandle<boolean, ToastCloseProps>;
  };
};

export type ToastActionAsHookContract = ToastCloseAsHookContract;
