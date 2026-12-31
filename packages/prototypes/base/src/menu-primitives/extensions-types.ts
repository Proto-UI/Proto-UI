import type { ActionContext, AnatomyFamily, ContextKey } from '@proto.ui/core/authoring';
import type {
  AsHookCaller,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  ObservedStateHandle,
  Prototype,
  State,
} from '@proto.ui/core';
import type { PresenceExposes, PresenceProps } from '../transition/types';

export type MenuExtensionFocusReason = 'programmatic' | 'keyboard' | 'pointer';

export type MenuSubContext = {
  subId: string;
  parentSubId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  parentOpen: boolean;
  /** Empty when no request said it. */
  requestReason: string;
  requestFocusReason: string;
  requestEntry: string;
  entrySeq: number;
};

export interface MenuGroupProps {
  a11yLabel?: string;
}
export type MenuGroupExposes = {};
export type MenuGroupAsHookContract = {};

export interface MenuLabelProps {}
export type MenuLabelExposes = {};
export type MenuLabelAsHookContract = {};

export interface MenuSeparatorProps {}
export type MenuSeparatorExposes = {};
export type MenuSeparatorAsHookContract = {};

export interface MenuCheckboxItemProps {
  checked?: boolean;
  defaultChecked?: boolean;
  indeterminate?: boolean;
  value?: string;
  textValue?: string;
  disabled?: boolean;
  closeOnCommit?: boolean;
  closeOnSelect?: boolean;
}
export type MenuCheckboxItemExposes = {
  checked: ExposeState<boolean>;
  indeterminate: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  checkedChange: ExposeEvent<{
    checked: boolean;
    value: string;
    reason: MenuExtensionFocusReason;
  }>;
  select: ExposeEvent<{ value: string; reason: MenuExtensionFocusReason }>;
};
export type MenuCheckboxItemAsHookContract = {
  state: {
    checked: State<boolean>;
    indeterminate: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuCheckboxItemProps>;
    focusVisible: ObservedStateHandle<boolean, MenuCheckboxItemProps>;
    hovered: State<boolean>;
    pressed: State<boolean>;
  };
};

export interface MenuRadioGroupProps {
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  a11yLabel?: string;
}
export type MenuRadioGroupExposes = {
  value: ExposeState<string>;
  disabled: ExposeState<boolean>;
  requestValue: ExposeMethod<(value: string, reason?: string) => boolean>;
  valueChange: ExposeEvent<{ value: string; reason: string }>;
};
export type MenuRadioGroupAsHookContract = {
  state: {
    value: State<string>;
    disabled: State<boolean>;
  };
};

export interface MenuRadioItemProps {
  value: string;
  textValue?: string;
  disabled?: boolean;
  closeOnCommit?: boolean;
  closeOnSelect?: boolean;
}
export type MenuRadioItemExposes = {
  checked: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
  select: ExposeEvent<{ value: string; reason: MenuExtensionFocusReason }>;
};
export type MenuRadioItemAsHookContract = {
  state: {
    checked: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuRadioItemProps>;
    focusVisible: ObservedStateHandle<boolean, MenuRadioItemProps>;
    hovered: State<boolean>;
    pressed: State<boolean>;
  };
};

export type MenuSubOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: MenuExtensionFocusReason | null;
  entry?: 'first' | 'last' | null;
}>;

export interface MenuSubProps {
  open?: boolean;
  defaultOpen?: boolean;
  disabled?: boolean;
}
export type MenuSubExposes = {
  open: ExposeState<boolean>;
  openSub: ExposeMethod<(reason?: string) => void>;
  close: ExposeMethod<(reason?: string) => void>;
  toggle: ExposeMethod<(reason?: string) => void>;
  requestOpen: ExposeMethod<(request: MenuSubOpenRequest) => boolean>;
  openChange: ExposeEvent<{
    open: boolean;
    reason: string | null;
    focusReason: MenuExtensionFocusReason | null;
  }>;
};
export type MenuSubAsHookContract = {
  state: { open: State<boolean> };
};

export interface MenuSubTriggerProps {
  value?: string;
  textValue?: string;
  disabled?: boolean;
}
export type MenuSubTriggerExposes = {
  expanded: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type MenuSubTriggerAsHookContract = {
  state: {
    expanded: State<boolean>;
    disabled: State<boolean>;
    focused: ObservedStateHandle<boolean, MenuSubTriggerProps>;
    focusVisible: ObservedStateHandle<boolean, MenuSubTriggerProps>;
    hovered: State<boolean>;
    pressed: State<boolean>;
  };
};

export type MenuSubContentProps = PresenceProps & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  avoidCollisions?: boolean;
  collisionPadding?: number;
};
export type MenuSubContentExposes = PresenceExposes & {
  open: ExposeState<boolean>;
  focusFirst: ExposeMethod<() => void>;
  focusLast: ExposeMethod<() => void>;
  focusNext: ExposeMethod<() => void>;
  focusPrev: ExposeMethod<() => void>;
};
export type MenuSubContentAsHookContract = {
  state: { open: State<boolean> };
};

export type MenuExtensionsConfig<ParentCtx extends Record<string, any>> = {
  slug: string;
  family: AnatomyFamily<any>;
  parentContext: ContextKey<ParentCtx>;
  panelContext?: ContextKey<{ value: string; open: boolean }>;
  /** The context of the submenus, for a family that declares it. */
  subContext?: ContextKey<MenuSubContext>;
  isParentOpen: (ctx: ParentCtx, panel: { value: string; open: boolean } | null) => boolean;
  isParentDisabled: (ctx: ParentCtx) => boolean;
  requestParentClose: (
    run: ActionContext,
    reason: string,
    focusReason: MenuExtensionFocusReason
  ) => void;
  useParentCollection?: boolean;
  focusableWhenDisabled?: boolean;
  parentHandlesSubmenuArrowRight?: boolean;
  parentHandlesSubmenuArrowLeft?: boolean;
};

export type MenuExtensionsProtocol = {
  groupScopeFamily: AnatomyFamily<any>;
  radioGroupFamily: AnatomyFamily<any>;
  subFamily: AnatomyFamily<any>;
  subContext: ContextKey<MenuSubContext>;
  groupHook: AsHookCaller<MenuGroupProps, MenuGroupExposes, MenuGroupAsHookContract>;
  labelHook: AsHookCaller<MenuLabelProps, MenuLabelExposes, MenuLabelAsHookContract>;
  separatorHook: AsHookCaller<
    MenuSeparatorProps,
    MenuSeparatorExposes,
    MenuSeparatorAsHookContract
  >;
  checkboxItemHook: AsHookCaller<
    MenuCheckboxItemProps,
    MenuCheckboxItemExposes,
    MenuCheckboxItemAsHookContract
  >;
  radioGroupHook: AsHookCaller<
    MenuRadioGroupProps,
    MenuRadioGroupExposes,
    MenuRadioGroupAsHookContract
  >;
  radioItemHook: AsHookCaller<
    MenuRadioItemProps,
    MenuRadioItemExposes,
    MenuRadioItemAsHookContract
  >;
  subHook: AsHookCaller<MenuSubProps, MenuSubExposes, MenuSubAsHookContract>;
  subTriggerHook: AsHookCaller<
    MenuSubTriggerProps,
    MenuSubTriggerExposes,
    MenuSubTriggerAsHookContract
  >;
  subContentHook: AsHookCaller<
    MenuSubContentProps,
    MenuSubContentExposes,
    MenuSubContentAsHookContract
  >;
  group: Prototype<MenuGroupProps, MenuGroupExposes>;
  label: Prototype<MenuLabelProps, MenuLabelExposes>;
  separator: Prototype<MenuSeparatorProps, MenuSeparatorExposes>;
  checkboxItem: Prototype<MenuCheckboxItemProps, MenuCheckboxItemExposes>;
  radioGroup: Prototype<MenuRadioGroupProps, MenuRadioGroupExposes>;
  radioItem: Prototype<MenuRadioItemProps, MenuRadioItemExposes>;
  sub: Prototype<MenuSubProps, MenuSubExposes>;
  subTrigger: Prototype<MenuSubTriggerProps, MenuSubTriggerExposes>;
  subContent: Prototype<MenuSubContentProps, MenuSubContentExposes>;
};
