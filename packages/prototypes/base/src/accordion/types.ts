import type {
  ActionHandle,
  DerivedHandle,
  EventHandle,
  Focusable,
  PropHandle,
  StateHandle,
} from '@proto.ui/core/authoring';
import type { DisclosureContent } from '../behaviors/disclosure-content';
import type {
  ObservedStateHandle,
  ExposeEvent,
  ExposeMethod,
  ExposeState,
  FocusRequestOptions,
  State,
} from '@proto.ui/core';

export type AccordionMode = 'single' | 'multiple';
export type AccordionReason = 'pointer' | 'keyboard' | 'programmatic';
export interface AccordionRootProps {
  mode?: AccordionMode;
  openItems?: string[];
  defaultOpenItems?: string[];
  allowEmpty?: boolean;
  disabled?: boolean;
  orientation?: 'vertical' | 'horizontal';
  direction?: 'ltr' | 'rtl';
  loop?: boolean;
}
export type AccordionOpenRequest = {
  openItems: string[];
  value: string;
  open: boolean;
  reason: AccordionReason;
};
export type AccordionRootExposes = {
  openCount: ExposeState<number>;
  getOpenItems: ExposeMethod<() => string[]>;
  requestOpen: ExposeMethod<(value: string, open: boolean, reason?: AccordionReason) => boolean>;
  openChange: ExposeEvent<AccordionOpenRequest>;
};
export type AccordionRootAsHookContract = { state: { openCount: State<number> } };
export interface AccordionRootHookResult {
  readonly openCount: DerivedHandle<number>;
  readonly orientation: PropHandle<'vertical' | 'horizontal'>;
  readonly direction: PropHandle<'ltr' | 'rtl'>;
  readonly requestOpen: ActionHandle<[string, boolean, string?], boolean>;
  readonly openChange: EventHandle<AccordionOpenRequest>;
}
export interface AccordionItemProps {
  value: string;
  disabled?: boolean;
}
export type AccordionItemExposes = {
  value: ExposeState<string>;
  open: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
};
export type AccordionItemAsHookContract = {
  state: { value: State<string>; open: State<boolean>; disabled: State<boolean> };
};
export interface AccordionItemHookResult {
  readonly value: PropHandle<string>;
  readonly open: DerivedHandle<boolean>;
  readonly disabled: DerivedHandle<boolean>;
}
export interface AccordionHeadingProps {
  level?: number;
}
export type AccordionHeadingExposes = { level: ExposeState<number> };
export type AccordionHeadingAsHookContract = { state: { level: State<number> } };
export interface AccordionHeadingHookResult {
  readonly level: PropHandle<number>;
}
export interface AccordionTriggerProps {}
export interface AccordionTriggerHookResult {
  readonly expanded: DerivedHandle<boolean>;
  readonly disabled: StateHandle<boolean>;
  readonly collapseBlocked: DerivedHandle<boolean>;
  /** The Root reads from right to left. */
  readonly rtl: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
}
export type AccordionTriggerExposes = {
  expanded: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  collapseBlocked: ExposeState<boolean>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type AccordionTriggerAsHookContract = {
  state: {
    expanded: State<boolean>;
    disabled: State<boolean>;
    collapseBlocked: State<boolean>;
    hovered: State<boolean>;
    pressed: State<boolean>;
    focused: ObservedStateHandle<boolean, AccordionTriggerProps>;
    focusVisible: ObservedStateHandle<boolean, AccordionTriggerProps>;
  };
};
export interface AccordionContentProps {
  keepMounted?: boolean;
  region?: boolean;
}
export type AccordionContentExposes = {
  open: ExposeState<boolean>;
  hidden: ExposeState<boolean>;
  bindPresence: ExposeMethod<(transition: import('../transition/types').TransitionHandles) => void>;
};
export type AccordionContentAsHookContract = {
  state: { open: State<boolean>; hidden: State<boolean> };
};
export type AccordionContentHandles = DisclosureContent;
