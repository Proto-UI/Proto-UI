import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import type { DialogPresenceExposes, DialogPresenceProps } from '../dialog/types';

export interface AlertDialogRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  a11yLabel?: string;
}

export type AlertDialogRootExposes = {
  open: ExposeState<boolean>;
  openAlertDialog: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;

  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: OverlayFocusReason;
  }>;
};

export type AlertDialogRootAsHookContract = {};

export interface AlertDialogTriggerProps {
  disabled?: boolean;
}

export type AlertDialogTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type AlertDialogTriggerAsHookContract = {
  state: AlertDialogCommandStateHandles;
};

export type AlertDialogCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, AlertDialogTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, AlertDialogTriggerProps>;
  pressed: State<boolean>;
};

export type AlertDialogMaskProps = DialogPresenceProps & {
  passthrough?: boolean;
};

export type AlertDialogMaskExposes = DialogPresenceExposes;

export type AlertDialogMaskAsHookContract = {};

export type AlertDialogContentProps = DialogPresenceProps;

export type AlertDialogContentExposes = DialogPresenceExposes & {
  open: ExposeState<boolean>;
};

export type AlertDialogContentAsHookContract = {};

export interface AlertDialogTitleProps {}

export type AlertDialogTitleExposes = {};

export type AlertDialogTitleAsHookContract = {};

export interface AlertDialogDescriptionProps {}

export type AlertDialogDescriptionExposes = {};

export type AlertDialogDescriptionAsHookContract = {};

export interface AlertDialogCancelProps {
  disabled?: boolean;
}

export type AlertDialogCancelExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type AlertDialogCancelAsHookContract = {
  state: AlertDialogCommandStateHandles;
};

export type AlertDialogActionProps = AlertDialogCancelProps;
export type AlertDialogActionExposes = AlertDialogCancelExposes & {
  action: ExposeEvent<{ reason: string }>;
};
export type AlertDialogActionAsHookContract = AlertDialogCancelAsHookContract;
