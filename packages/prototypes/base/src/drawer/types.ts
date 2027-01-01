import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  State,
} from '@proto.ui/core';
import type { OverlayFocusReason } from '../behaviors/overlay-root';
import type {
  DialogPresenceExposes as DrawerPresenceExposes,
  DialogPresenceProps as DrawerPresenceProps,
} from '../dialog/types';

export type DrawerSide = 'top' | 'right' | 'bottom' | 'left';

export type DrawerExtentUnit = 'logical' | 'root-text' | 'available' | 'available-minus-root-text';
export type DrawerExtentLength = { unit: DrawerExtentUnit; value: number };

export interface DrawerRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  a11yLabel?: string;
}

export type DrawerRootExposes = {
  open: ExposeState<boolean>;
  openDrawer: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  /** The request channel of the other parts. */
  request: ExposeMethod<(open: boolean, reason: string, focusReason: OverlayFocusReason) => void>;
  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: OverlayFocusReason;
  }>;
};

export type DrawerRootStateHandles = {
  open: State<boolean>;
};

export type DrawerRootAsHookContract = {
  state: DrawerRootStateHandles;
};

export interface DrawerTriggerProps {
  disabled?: boolean;
}

export type DrawerTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type DrawerTriggerAsHookContract = {
  state: DrawerCommandStateHandles;
};

export type DrawerCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, DrawerTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, DrawerTriggerProps>;
  pressed: State<boolean>;
};

export type DrawerMaskProps = DrawerPresenceProps & {
  passthrough?: boolean;
};

export type DrawerMaskExposes = DrawerPresenceExposes;

export type DrawerMaskAsHookContract = {};

export type DrawerContentProps = DrawerPresenceProps & {
  side?: DrawerSide;
  /** Vertical: absent/empty points fit content. Horizontal: absent/empty points use [1]. Explicit points are fractions of the capped full extent. */
  snapPoints?: readonly number[];
  /** Validated on every edge; ignored in fractional mode. */
  minExtent?: DrawerExtentLength;
  /** Neutral extent cap, shared by sizing, edge attachment and drag. Horizontal default: 20 root-text units. */
  maxExtent?: DrawerExtentLength;
  snapPoint?: number;
  defaultSnapPoint?: number;
  dragDismissible?: boolean;
  /** Visible fraction below which a completed drag requests close. Default 0.25. */
  dragDismissThreshold?: number;
  /**
   * Room in px to the edge and to both sides. It closes between the lowest snap point and the full
   * extent. Default 0.
   */
  inset?: number;
};

export type DrawerContentExposes = DrawerPresenceExposes & {
  open: ExposeState<boolean>;
  snapPoint: ExposeState<number>;
  dragging: ExposeState<boolean>;
  dragProgress: ExposeState<number>;
  offsetPercentage: ExposeState<number>;
  extentValid: ExposeState<boolean>;
  full: ExposeState<boolean>;
  draggedOut: ExposeState<boolean>;
  requestSnapPoint: ExposeMethod<(value: number, reason?: string) => void>;
  snapPointChange: ExposeEvent<{ snapPoint: number; reason: string }>;
};

export type DrawerContentAsHookContract = {
  state: { snapPoint: State<number>; dragging: State<boolean>; draggedOut: State<boolean> };
};

export interface DrawerTitleProps {}

export type DrawerTitleExposes = {};

export type DrawerTitleAsHookContract = {};

export interface DrawerDescriptionProps {}

export type DrawerDescriptionExposes = {};

export type DrawerDescriptionAsHookContract = {};

export interface DrawerCloseProps {
  disabled?: boolean;
}

export type DrawerCloseExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};

export type DrawerCloseAsHookContract = {
  state: DrawerCommandStateHandles;
};

export interface DrawerHandleProps {
  disabled?: boolean;
  a11yLabel?: string;
}
export type DrawerHandleExposes = {
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: { reason?: 'programmatic' | 'keyboard' | 'pointer' }) => void>;
};
export type DrawerHandleAsHookContract = {
  state: {
    focused: ObservedStateHandle<boolean, DrawerHandleProps>;
    focusVisible: ObservedStateHandle<boolean, DrawerHandleProps>;
  };
};

export interface DrawerHeaderProps {}
export type DrawerHeaderExposes = {};
export type DrawerHeaderAsHookContract = {};

export interface DrawerFooterProps {}
export type DrawerFooterExposes = {};
export type DrawerFooterAsHookContract = {};
