import type { AsHookCaller, Prototype } from '@proto.ui/core';
import type * as Contracts from '../search-primitives/types';
import comboboxEmptyProto from './empty.proto';
import comboboxTriggerProto from './trigger.proto';
import comboboxGroupProto, { asComboboxGroup as asComboboxGroupProto } from './group.proto';
import comboboxLabelProto from './label.proto';
import comboboxSeparatorProto from './separator.proto';
import comboboxChipsProto from './chips.proto';
import comboboxChipRemoveProto from './chip-remove.proto';
import { createSearchFamily } from '../search-primitives/family';
import {
  COMBOBOX_FAMILY,
  COMBOBOX_GROUP_FAMILY,
  COMBOBOX_CONTEXT,
  COMBOBOX_CHIP_CONTEXT,
} from '../search-primitives/identities';
const protocol = createSearchFamily('combobox', 'combobox', {
  family: COMBOBOX_FAMILY,
  groupScopeFamily: COMBOBOX_GROUP_FAMILY,
  context: COMBOBOX_CONTEXT,
  chipContext: COMBOBOX_CHIP_CONTEXT,
});
export { COMBOBOX_FAMILY, COMBOBOX_GROUP_FAMILY };
export const comboboxRoot = protocol.root;
export const asComboboxRoot = protocol.rootHook;
export const comboboxInput = protocol.input;
export const asComboboxInput = protocol.inputHook;
export const comboboxContent = protocol.content;
export const asComboboxContent = protocol.contentHook;
export const comboboxItem = protocol.item;
export const asComboboxItem = protocol.itemHook;
export const comboboxEmpty = comboboxEmptyProto as Prototype<
  Contracts.SearchEmptyProps,
  Contracts.SearchEmptyExposes
>;
export { asComboboxEmpty } from './empty.proto';
export const comboboxTrigger = comboboxTriggerProto as Prototype<
  Contracts.SearchTriggerProps,
  Contracts.SearchTriggerExposes
>;
export { asComboboxTrigger } from './trigger.proto';
export const comboboxGroup = comboboxGroupProto as Prototype<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes
>;
export const asComboboxGroup = asComboboxGroupProto as unknown as AsHookCaller<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes,
  Contracts.SearchGroupAsHookContract
>;
export const comboboxLabel = comboboxLabelProto as Prototype<
  Contracts.SearchLabelProps,
  Contracts.SearchLabelExposes
>;
export { asComboboxLabel } from './label.proto';
export const comboboxSeparator = comboboxSeparatorProto as Prototype<
  Contracts.SearchSeparatorProps,
  Contracts.SearchSeparatorExposes
>;
export { asComboboxSeparator } from './separator.proto';
export const comboboxChips = comboboxChipsProto as Prototype<
  Contracts.ComboboxChipsProps,
  Contracts.ComboboxChipsExposes
>;
export { asComboboxChips } from './chips.proto';
export const comboboxChip = protocol.chip;
export const asComboboxChip = protocol.chipHook;
export const comboboxChipRemove = comboboxChipRemoveProto as Prototype<
  Contracts.ComboboxChipRemoveProps,
  Contracts.ComboboxChipRemoveExposes
>;
export { asComboboxChipRemove } from './chip-remove.proto';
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
