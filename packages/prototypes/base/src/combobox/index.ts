import { createSearchFamily } from '../search-primitives/family';
const protocol = createSearchFamily('combobox', 'combobox');
export const COMBOBOX_FAMILY = protocol.family;
export const COMBOBOX_GROUP_FAMILY = protocol.groupScopeFamily;
export const comboboxRoot = protocol.root;
export const asComboboxRoot = protocol.rootHook;
export const comboboxInput = protocol.input;
export const asComboboxInput = protocol.inputHook;
export const comboboxContent = protocol.content;
export const asComboboxContent = protocol.contentHook;
export const comboboxItem = protocol.item;
export const asComboboxItem = protocol.itemHook;
export const comboboxEmpty = protocol.empty;
export const asComboboxEmpty = protocol.emptyHook;
export const comboboxTrigger = protocol.trigger;
export const asComboboxTrigger = protocol.triggerHook;
export const comboboxGroup = protocol.group;
export const asComboboxGroup = protocol.groupHook;
export const comboboxLabel = protocol.label;
export const asComboboxLabel = protocol.labelHook;
export const comboboxSeparator = protocol.separator;
export const asComboboxSeparator = protocol.separatorHook;
export const comboboxChips = protocol.chips;
export const asComboboxChips = protocol.chipsHook;
export const comboboxChip = protocol.chip;
export const asComboboxChip = protocol.chipHook;
export const comboboxChipRemove = protocol.chipRemove;
export const asComboboxChipRemove = protocol.chipRemoveHook;
export default comboboxRoot;
export type {
  ComboboxRootProps,
  ComboboxRootExposes,
  ComboboxRootAsHookContract,
  ComboboxValuesChangeDetail,
  ComboboxChipsProps,
  ComboboxChipsExposes,
  ComboboxChipsAsHookContract,
  ComboboxChipProps,
  ComboboxChipExposes,
  ComboboxChipAsHookContract,
  ComboboxChipRemoveProps,
  ComboboxChipRemoveExposes,
  ComboboxChipRemoveAsHookContract,
  SearchInputProps as ComboboxInputProps,
  SearchInputExposes as ComboboxInputExposes,
  SearchInputAsHookContract as ComboboxInputAsHookContract,
  SearchContentProps as ComboboxContentProps,
  SearchContentExposes as ComboboxContentExposes,
  SearchContentAsHookContract as ComboboxContentAsHookContract,
  SearchItemProps as ComboboxItemProps,
  SearchItemExposes as ComboboxItemExposes,
  SearchItemAsHookContract as ComboboxItemAsHookContract,
  SearchEmptyProps as ComboboxEmptyProps,
  SearchEmptyExposes as ComboboxEmptyExposes,
  SearchEmptyAsHookContract as ComboboxEmptyAsHookContract,
  SearchTriggerProps as ComboboxTriggerProps,
  SearchTriggerExposes as ComboboxTriggerExposes,
  SearchTriggerAsHookContract as ComboboxTriggerAsHookContract,
  SearchGroupProps as ComboboxGroupProps,
  SearchGroupExposes as ComboboxGroupExposes,
  SearchGroupAsHookContract as ComboboxGroupAsHookContract,
  SearchLabelProps as ComboboxLabelProps,
  SearchLabelExposes as ComboboxLabelExposes,
  SearchLabelAsHookContract as ComboboxLabelAsHookContract,
  SearchSeparatorProps as ComboboxSeparatorProps,
  SearchSeparatorExposes as ComboboxSeparatorExposes,
  SearchSeparatorAsHookContract as ComboboxSeparatorAsHookContract,
} from '../search-primitives/types';
