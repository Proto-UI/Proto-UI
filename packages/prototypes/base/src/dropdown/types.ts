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
import type { MenuFocusReason, MenuOpenRequest } from '../menu-primitives/action-menu';
import type { PresenceExposes, PresenceProps, TransitionState } from '../transition/types';

export type DropdownFocusReason = MenuFocusReason;
export type DropdownOpenRequest = MenuOpenRequest;

export interface DropdownRootProps {
  // P-BASE-DROPDOWN-MENU-PROPS
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
  closeOnItemCommit?: boolean;
  openEntry?: DropdownOpenEntry;
  openEntryValue?: string;
}

export type DropdownRootExposes = {
  // P-BASE-DROPDOWN-MENU-REQUESTS
  open: ExposeState<boolean>;
  openDropdown: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  requestOpen: ExposeMethod<(request: DropdownOpenRequest) => boolean>;
  requestFromTrigger: ExposeMethod<
    (
      open: boolean,
      reason: string,
      focusReason: DropdownFocusReason,
      entry: '' | 'first' | 'last'
    ) => void
  >;
  clearActive: ExposeMethod<() => void>;
  openChange: ExposeEvent<{
    open: boolean;
    reason: string;
    focusReason: DropdownFocusReason;
  }>;
} & CollectionExposes;

export type DropdownRootStateHandles = { open: State<boolean> };
export type DropdownRootAsHookContract = {
  state: { collectionCount: State<number>; open: State<boolean> };
};

export interface DropdownTriggerProps {
  disabled?: boolean;
}

export type DropdownTriggerExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};

export type DropdownCommandStateHandles = {
  disabled: State<boolean>;
  hovered: State<boolean>;
  focused: ObservedStateHandle<boolean, DropdownTriggerProps>;
  focusVisible: ObservedStateHandle<boolean, DropdownTriggerProps>;
  pressed: State<boolean>;
};

export type DropdownTriggerAsHookContract = { state: DropdownCommandStateHandles };

export type DropdownContentProps = PresenceProps & {
  // P-BASE-DROPDOWN-MENU-CONTENT-POSITION
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
  // P-BASE-DROPDOWN-MENU-CONTENT-ANCHOR-TRANSFORM
  excludeAnchorTranslation?: boolean;
};

export type DropdownContentExposes = PresenceExposes & {
  open: ExposeState<boolean>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  focusNext: ExposeMethod<() => void>;
  focusPrev: ExposeMethod<() => void>;
};

export type DropdownContentStateHandles = {
  open: State<boolean>;
  transitionState: State<TransitionState>;
  isPresent: State<boolean>;
};
export type DropdownContentAsHookContract = {
  state: DropdownContentStateHandles;
};
export type DropdownContentHandles = {
  stateHandles: {
    open: BorrowedStateHandle<boolean, DropdownContentProps>;
    transitionState: BorrowedStateHandle<TransitionState, DropdownContentProps>;
    isPresent: BorrowedStateHandle<boolean, DropdownContentProps>;
  };
};

export interface DropdownItemProps {
  disabled?: boolean;
  value?: string;
  textValue?: string;
  closeOnCommit?: boolean;
}

export type DropdownItemExposes = {
  disabled: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  active: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  // P-BASE-DROPDOWN-MENU-ITEM-SELECT
  select: ExposeEvent<{ value: string; reason: DropdownFocusReason }>;
} & CollectionItemExposes;

export type DropdownItemAsHookContract = {
  state: DropdownCommandStateHandles & { active: State<boolean> };
};

export type DropdownOpenEntry = 'active-or-first' | 'first' | 'last' | 'value-or-first';

export type DropdownMenuItemSnapshot = CollectionItemSnapshot &
  Readonly<{ value: string; textValue: string; disabled: boolean }>;

export interface DropdownGroupProps {
  a11yLabel?: string;
}
export interface DropdownLabelProps {}
export interface DropdownSeparatorProps {}
export interface DropdownShortcutProps {}
