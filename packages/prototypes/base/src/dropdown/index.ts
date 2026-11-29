import dropdownRoot from './root.proto';
import { DROPDOWN_EXTENSIONS } from './shared';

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
export { asDropdownTrigger, default as dropdownTrigger } from './trigger.proto';
export { asDropdownContent, default as dropdownContent } from './content.proto';
export { asDropdownItem, default as dropdownItem } from './item.proto';

export default dropdownRoot;

export { asDropdownGroup, default as dropdownGroup } from './group.proto';
export type { DropdownGroupProps } from './types';

export { asDropdownLabel, default as dropdownLabel } from './label.proto';
export type { DropdownLabelProps } from './types';

export { asDropdownSeparator, default as dropdownSeparator } from './separator.proto';
export type { DropdownSeparatorProps } from './types';

export { asDropdownShortcut, default as dropdownShortcut } from './shortcut.proto';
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
