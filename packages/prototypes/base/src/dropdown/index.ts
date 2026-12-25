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
import { DROPDOWN_EXTENSIONS } from './shared';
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
} from '../menu-primitives/extensions';

export { asDropdownRoot, default as dropdownRoot } from './root.proto';
export { asDropdownContent, default as dropdownContent } from './content.proto';
export { asDropdownItem, default as dropdownItem } from './item.proto';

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

export const DROPDOWN_RADIO_GROUP_FAMILY = DROPDOWN_EXTENSIONS.radioGroupFamily;
export const DROPDOWN_SUB_FAMILY = DROPDOWN_EXTENSIONS.subFamily;
export const dropdownCheckboxItem = DROPDOWN_EXTENSIONS.checkboxItem;
export const asDropdownCheckboxItem = DROPDOWN_EXTENSIONS.checkboxItemHook;
export const dropdownRadioGroup = DROPDOWN_EXTENSIONS.radioGroup;
export const asDropdownRadioGroup = DROPDOWN_EXTENSIONS.radioGroupHook;
export const dropdownRadioItem = DROPDOWN_EXTENSIONS.radioItem;
export const asDropdownRadioItem = DROPDOWN_EXTENSIONS.radioItemHook;
export const dropdownSub = DROPDOWN_EXTENSIONS.sub;
export const asDropdownSub = DROPDOWN_EXTENSIONS.subHook;
export const dropdownSubTrigger = DROPDOWN_EXTENSIONS.subTrigger;
export const asDropdownSubTrigger = DROPDOWN_EXTENSIONS.subTriggerHook;
export const dropdownSubContent = DROPDOWN_EXTENSIONS.subContent;
export const asDropdownSubContent = DROPDOWN_EXTENSIONS.subContentHook;
