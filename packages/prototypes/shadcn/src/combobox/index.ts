import {
  asComboboxGroup,
  asComboboxLabel,
  asComboboxSeparator,
} from '@proto.ui/prototypes-base/combobox';
import { createShadcnSearchGrouping } from '../search-extensions';

export { default as comboboxRoot } from './root.proto';
export { default as comboboxInput } from './input.proto';
export { default as comboboxContent } from './content.proto';
export { default as comboboxItem } from './item.proto';
export { default as comboboxEmpty } from './empty.proto';
export { default as comboboxTrigger } from './trigger.proto';
export { default as comboboxChips } from './chips.proto';
export { default as comboboxChip } from './chip.proto';
export { default as comboboxChipRemove } from './chip-remove.proto';

const grouping = createShadcnSearchGrouping({
  slug: 'combobox',
  hooks: {
    group: asComboboxGroup,
    label: asComboboxLabel,
    separator: asComboboxSeparator,
  },
});
export const comboboxGroup = grouping.group;
export const comboboxLabel = grouping.label;
export const comboboxSeparator = grouping.separator;

export { default } from './root.proto';
export type {
  ComboboxRootProps,
  ComboboxRootExposes,
  ComboboxInputProps,
  ComboboxInputExposes,
  ComboboxContentProps,
  ComboboxContentExposes,
  ComboboxItemProps,
  ComboboxItemExposes,
  ComboboxEmptyProps,
  ComboboxEmptyExposes,
  ComboboxTriggerProps,
  ComboboxTriggerExposes,
} from './types';
export type { ComboboxChipsProps, ComboboxChipsExposes } from './chips.proto';
export type { ComboboxChipProps, ComboboxChipExposes } from './chip.proto';
export type { ComboboxChipRemoveProps, ComboboxChipRemoveExposes } from './chip-remove.proto';
export type {
  ComboboxGroupExposes,
  ComboboxLabelExposes,
  ComboboxSeparatorExposes,
} from '@proto.ui/prototypes-base/combobox';
export type {
  ShadcnSearchGroupProps as ComboboxGroupProps,
  ShadcnSearchLabelProps as ComboboxLabelProps,
  ShadcnSearchSeparatorProps as ComboboxSeparatorProps,
} from '../search-extensions';
