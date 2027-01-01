import type { DerivedHandle, Focusable, PropHandle, StateHandle } from '@proto.ui/core/authoring';
import type { ExposeEvent, ExposeMethod, ExposeState, FocusRequestOptions } from '@proto.ui/core';
import type { OverlayCommand } from '../behaviors/overlay-command';
import type { ButtonExposes, ButtonProps } from '../button';
export interface TreeRootProps {
  value?: string;
  defaultValue?: string;
  expandedKeys?: readonly string[];
  defaultExpandedKeys?: readonly string[];
  disabled?: boolean;
  readOnly?: boolean;
  direction?: 'ltr' | 'rtl';
  a11yLabel?: string;
}
export interface TreeItemProps {
  nodeKey?: string;
  parentKey?: string;
  textValue?: string;
  disabled?: boolean;
}
export interface TreeGroupProps {
  nodeKey?: string;
}
export type TreeToggleProps = TreeGroupProps & ButtonProps;
export type TreeRootExposes = {
  value: ExposeState<string>;
  invalid: ExposeState<boolean>;
  valueChange: ExposeEvent<{ value: string }>;
  expandedChange: ExposeEvent<{ expandedKeys: string[] }>;
  /** Every key, parents before their children. Empty while the hierarchy is invalid. */
  getKeys: ExposeMethod<() => string[]>;
  getExpandedKeys: ExposeMethod<() => string[]>;
  refresh: ExposeMethod<() => void>;
  requestValue: ExposeMethod<(key: string) => boolean>;
  requestExpanded: ExposeMethod<(key: string, open: boolean) => boolean>;
};
export type TreeItemExposes = {
  nodeKey: ExposeState<string>;
  parentKey: ExposeState<string>;
  textValue: ExposeState<string>;
  hovered: ExposeState<boolean>;
  pressed: ExposeState<boolean>;
  selected: ExposeState<boolean>;
  expanded: ExposeState<boolean>;
  hidden: ExposeState<boolean>;
  disabled: ExposeState<boolean>;
  level: ExposeState<number>;
  position: ExposeState<number>;
  setSize: ExposeState<number>;
  branch: ExposeState<boolean>;
  focused: ExposeState<boolean>;
  focusVisible: ExposeState<boolean>;
  focusSelf: ExposeMethod<(options?: FocusRequestOptions) => void>;
};
export type TreeGroupExposes = Record<string, never>;
export type TreeToggleExposes = ButtonExposes & { expanded: ExposeState<boolean> };

export interface TreeRootHookResult {
  readonly value: StateHandle<string>;
  readonly invalid: StateHandle<boolean>;
  readonly direction: PropHandle<'ltr' | 'rtl'>;
}
export interface TreeItemHookResult {
  readonly selected: DerivedHandle<boolean>;
  readonly expanded: DerivedHandle<boolean>;
  readonly branch: DerivedHandle<boolean>;
  readonly hidden: DerivedHandle<boolean>;
  readonly disabled: DerivedHandle<boolean>;
  readonly level: DerivedHandle<number>;
  readonly hovered: StateHandle<boolean>;
  readonly pressed: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
}
export interface TreeGroupHookResult {
  readonly hidden: DerivedHandle<boolean>;
  /** The Root reads from right to left. */
  readonly rtl: DerivedHandle<boolean>;
}
export type TreeToggleHookResult = OverlayCommand & {
  readonly expanded: DerivedHandle<boolean>;
  /** The Item of the same key is the chosen one, so the arrow lies on its colour. */
  readonly selected: DerivedHandle<boolean>;
  readonly rtl: DerivedHandle<boolean>;
};
