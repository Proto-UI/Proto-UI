import { asDropdownContent as asDropdownContent04 } from './content.proto';
import type {
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles,
} from './types';
import { asDropdownRoot as asDropdownRoot04 } from './root.proto';
import type { DropdownRootProps, DropdownRootExposes, DropdownRootAsHookContract } from './types';
import { asDropdownItem as asDropdownItem04 } from './item.proto';
import type { DropdownItemProps, DropdownItemExposes, DropdownItemAsHookContract } from './types';
import type { AsHookCaller, Prototype, State } from '@proto.ui/core';
import dropdownRoot from './root.proto';
import dropdownGroupProto, { asDropdownGroup as asDropdownGroupProto } from './group.proto';
import dropdownLabelProto, { asDropdownLabel as asDropdownLabelProto } from './label.proto';
import dropdownSeparatorProto, {
  asDropdownSeparator as asDropdownSeparatorProto,
} from './separator.proto';
import dropdownShortcutProto, {
  asDropdownShortcut as asDropdownShortcutProto,
} from './shortcut.proto';
import dropdownTriggerProto, { asDropdownTrigger as asDropdownTriggerProto } from './trigger.proto';
import type {
  DropdownTriggerAsHookContract,
  DropdownTriggerExposes,
  DropdownTriggerProps,
  DropdownGroupProps,
  DropdownLabelProps,
  DropdownSeparatorProps,
  DropdownShortcutProps,
} from './types';

export type {
  DropdownContentAsHookContract,
  DropdownContentExposes,
  DropdownContentProps,
  DropdownContentStateHandles,
  DropdownItemAsHookContract,
  DropdownItemExposes,
  DropdownItemProps,
  DropdownRootAsHookContract,
  DropdownRootExposes,
  DropdownRootProps,
  DropdownRootStateHandles,
  DropdownTriggerAsHookContract,
  DropdownTriggerExposes,
  DropdownTriggerProps,
} from './types';
export type {
  MenuCheckboxItemAsHookContract as DropdownCheckboxItemAsHookContract,
  MenuCheckboxItemExposes as DropdownCheckboxItemExposes,
  MenuCheckboxItemProps as DropdownCheckboxItemProps,
  MenuRadioGroupAsHookContract as DropdownRadioGroupAsHookContract,
  MenuRadioGroupExposes as DropdownRadioGroupExposes,
  MenuRadioGroupProps as DropdownRadioGroupProps,
  MenuRadioItemAsHookContract as DropdownRadioItemAsHookContract,
  MenuRadioItemExposes as DropdownRadioItemExposes,
  MenuRadioItemProps as DropdownRadioItemProps,
  MenuSubAsHookContract as DropdownSubAsHookContract,
  MenuSubContentAsHookContract as DropdownSubContentAsHookContract,
  MenuSubContentExposes as DropdownSubContentExposes,
  MenuSubContentProps as DropdownSubContentProps,
  MenuSubExposes as DropdownSubExposes,
  MenuSubOpenRequest as DropdownSubOpenRequest,
  MenuSubProps as DropdownSubProps,
  MenuSubTriggerAsHookContract as DropdownSubTriggerAsHookContract,
  MenuSubTriggerExposes as DropdownSubTriggerExposes,
  MenuSubTriggerProps as DropdownSubTriggerProps,
} from '../menu-primitives/extensions-types';

export { default as dropdownRoot } from './root.proto';
export const asDropdownRoot = asDropdownRoot04 as unknown as AsHookCaller<
  DropdownRootProps,
  DropdownRootExposes,
  DropdownRootAsHookContract
>;
export { default as dropdownContent } from './content.proto';
export const asDropdownContent = asDropdownContent04 as unknown as AsHookCaller<
  DropdownContentProps,
  DropdownContentExposes,
  DropdownContentAsHookContract,
  DropdownContentHandles
>;
export { default as dropdownItem } from './item.proto';
export const asDropdownItem = asDropdownItem04 as unknown as AsHookCaller<
  DropdownItemProps,
  DropdownItemExposes,
  DropdownItemAsHookContract
>;
export { asDropdownCheckboxItem, default as dropdownCheckboxItem } from './checkbox-item.proto';
export { asDropdownRadioGroup, default as dropdownRadioGroup } from './radio-group.proto';
export { asDropdownRadioItem, default as dropdownRadioItem } from './radio-item.proto';
export { asDropdownSub, default as dropdownSub } from './sub.proto';
export { asDropdownSubTrigger, default as dropdownSubTrigger } from './sub-trigger.proto';
export { asDropdownSubContent, default as dropdownSubContent } from './sub-content.proto';
export { DROPDOWN_RADIO_GROUP_FAMILY, DROPDOWN_SUB_FAMILY } from './authoring';

export default dropdownRoot;

export const asDropdownTrigger: AsHookCaller<
  DropdownTriggerProps,
  DropdownTriggerExposes,
  DropdownTriggerAsHookContract
> = asDropdownTriggerProto as unknown as AsHookCaller<
  DropdownTriggerProps,
  DropdownTriggerExposes,
  DropdownTriggerAsHookContract
>;
export const dropdownTrigger: Prototype<DropdownTriggerProps, DropdownTriggerExposes> =
  dropdownTriggerProto as Prototype<DropdownTriggerProps, DropdownTriggerExposes>;

export const asDropdownGroup: AsHookCaller<DropdownGroupProps> =
  asDropdownGroupProto as unknown as AsHookCaller<DropdownGroupProps>;
export const dropdownGroup: Prototype<DropdownGroupProps> =
  dropdownGroupProto as Prototype<DropdownGroupProps>;
export type { DropdownGroupProps } from './types';

export const asDropdownLabel: AsHookCaller<DropdownLabelProps> =
  asDropdownLabelProto as unknown as AsHookCaller<DropdownLabelProps>;
export const dropdownLabel: Prototype<DropdownLabelProps> =
  dropdownLabelProto as Prototype<DropdownLabelProps>;
export type { DropdownLabelProps } from './types';

export const asDropdownSeparator: AsHookCaller<DropdownSeparatorProps> =
  asDropdownSeparatorProto as unknown as AsHookCaller<DropdownSeparatorProps>;
export const dropdownSeparator: Prototype<DropdownSeparatorProps> =
  dropdownSeparatorProto as Prototype<DropdownSeparatorProps>;
export type { DropdownSeparatorProps } from './types';

export const asDropdownShortcut: AsHookCaller<
  DropdownShortcutProps,
  Record<string, unknown>,
  { state: { active: State<boolean> } }
> = asDropdownShortcutProto as unknown as AsHookCaller<
  DropdownShortcutProps,
  Record<string, unknown>,
  { state: { active: State<boolean> } }
>;
export const dropdownShortcut: Prototype<DropdownShortcutProps> =
  dropdownShortcutProto as Prototype<DropdownShortcutProps>;
export type { DropdownShortcutProps } from './types';
