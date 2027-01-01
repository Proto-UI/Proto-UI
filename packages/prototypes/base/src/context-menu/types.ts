import type {
  ObservedStateHandle,
  BorrowedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';
import type {
  CollectionExposes,
  CollectionItemExposes,
  CollectionItemSnapshotExposed as CollectionItemSnapshot,
} from '@proto.ui/core';
import type { MenuFocusReason, MenuPointRequest } from '../menu-primitives/action-menu';
import type { PresenceExposes, PresenceProps, TransitionState } from '../transition/types';

export type ContextMenuFocusReason = MenuFocusReason;
export type ContextMenuOpenRequest = MenuPointRequest;

export interface ContextMenuRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  closeOnItemCommit?: boolean;
  openEntry?: ContextMenuOpenEntry;
  openEntryValue?: string;
}

export type ContextMenuRootExposes = {
  open: ExposeState<boolean>;
  openContextMenu: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  requestOpen: ExposeMethod<(request: ContextMenuOpenRequest) => boolean>;
  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: ContextMenuFocusReason;
  }>;
} & CollectionExposes;

export type ContextMenuRootStateHandles = { open: State<boolean> };
/** Open is owned by the authored helper child, not this Root capture frame. */
export type ContextMenuRootAsHookContract = {
  state: { collectionCount: State<number>; open: State<boolean> };
};

export interface ContextMenuTriggerProps {
  disabled?: boolean;
}

export type ContextMenuTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};

export type ContextMenuCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, ContextMenuTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, ContextMenuTriggerProps>;
  pressed: State<boolean>;
};

export type ContextMenuTriggerAsHookContract = { state: ContextMenuCommandStateHandles };

export type ContextMenuContentProps = PresenceProps & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;

  excludeAnchorTranslation?: boolean;
};

export type ContextMenuContentExposes = PresenceExposes & {
  open: ExposeState<boolean>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  focusNext: ExposeMethod<() => void>;
  focusPrev: ExposeMethod<() => void>;
};

export type ContextMenuContentStateHandles = {
  open: State<boolean>;
  transitionState: State<TransitionState>;
  isPresent: State<boolean>;
};
export type ContextMenuContentAsHookContract = {
  state: ContextMenuContentStateHandles;
};
export type ContextMenuContentHandles = {
  stateHandles: {
    open: BorrowedStateHandle<boolean, ContextMenuContentProps>;
    transitionState: BorrowedStateHandle<TransitionState, ContextMenuContentProps>;
    isPresent: BorrowedStateHandle<boolean, ContextMenuContentProps>;
  };
};

export interface ContextMenuItemProps {
  disabled?: boolean;
  value?: string;
  textValue?: string;
  closeOnCommit?: boolean;
}

export type ContextMenuItemExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  active: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;

  select: ExposeEvent<{ value: string; reason: ContextMenuFocusReason }>;
} & CollectionItemExposes;

export type ContextMenuItemAsHookContract = {
  state: ContextMenuCommandStateHandles & { active: State<boolean> };
};

export type ContextMenuOpenEntry = 'active-or-first' | 'first' | 'last' | 'value-or-first';

export type ContextMenuMenuItemSnapshot = CollectionItemSnapshot &
  Readonly<{ value: string; textValue: string; disabled: boolean }>;
