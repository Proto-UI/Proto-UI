import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import type { TransitionState } from '../transition/types';

export interface DialogRootProps {
  // P-BASE-DIALOG-PROPS
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  alert?: boolean;
  a11yLabel?: string;
}

export type DialogRootExposes = {
  // P-BASE-DIALOG-OPEN-EXPOSE
  open: ExposeState<boolean>;
  openDialog: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  /** The request channel of the other parts. */
  request: ExposeMethod<(open: boolean, reason: string, focusReason: OverlayFocusReason) => void>;
  // P-BASE-DIALOG-OPEN-CHANGE
  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: OverlayFocusReason;
  }>;
};

export type DialogRootStateHandles = {
  open: State<boolean>;
};

export type DialogRootAsHookContract = {
  state: DialogRootStateHandles;
};

export interface DialogTriggerProps {
  // P-BASE-DIALOG-TRIGGER-DISABLED
  disabled?: boolean;
}

export type DialogTriggerExposes = {
  // P-BASE-DIALOG-TRIGGER-COMMAND, P-BASE-DIALOG-TRIGGER-DISABLED
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type DialogTriggerAsHookContract = {
  state: DialogCommandStateHandles;
};

export type DialogCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, DialogTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, DialogTriggerProps>;
  pressed: State<boolean>;
};

/** When the view of a dialog part comes and goes. */
export type DialogPresenceProps = {
  /** Lets a part that is open from the start enter as well. */
  appear?: boolean;
  /** How long the part enters and leaves, in milliseconds. */
  enterDuration?: number;
  leaveDuration?: number;
};

export type DialogPresenceExposes = {
  transitionState: ExposeState<TransitionState>;
  isPresent: ExposeState<boolean>;
  beforeEnter: ExposeEvent<void>;
  afterEnter: ExposeEvent<void>;
  beforeLeave: ExposeEvent<void>;
  afterLeave: ExposeEvent<void>;
};

export type DialogMaskProps = DialogPresenceProps & {
  // P-BASE-DIALOG-MASK-PASSTHROUGH
  passthrough?: boolean;
};

export type DialogMaskExposes = DialogPresenceExposes;

export type DialogMaskAsHookContract = {};

export type DialogContentProps = DialogPresenceProps & {
  // P-BASE-DIALOG-CONTENT-ENTRY-POLICY
  // Counts for the next time the dialog opens; an open dialog keeps its focus.
  focusEntry?: 'auto' | 'manual' | 'content';
};

export type DialogContentExposes = DialogPresenceExposes & {
  // P-BASE-DIALOG-CONTENT-PRESENCE
  open: ExposeState<boolean>;
};

export type DialogContentAsHookContract = {};

export interface DialogTitleProps {}

export type DialogTitleExposes = {};

export type DialogTitleAsHookContract = {};

export interface DialogDescriptionProps {}

export type DialogDescriptionExposes = {};

export type DialogDescriptionAsHookContract = {};

export interface DialogCloseProps {
  // P-BASE-DIALOG-CLOSE-DISABLED
  disabled?: boolean;
}

export type DialogCloseExposes = {
  // P-BASE-DIALOG-CLOSE-COMMAND, P-BASE-DIALOG-CLOSE-DISABLED
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type DialogCloseAsHookContract = {
  state: DialogCommandStateHandles;
};
