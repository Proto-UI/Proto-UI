import {
  asComboboxGroup,
  asComboboxLabel,
  asComboboxSeparator,
} from '@proto.ui/prototypes-base/combobox';
import { createLiquidGlassSearchGrouping } from '../search-extensions';

export { default as comboboxRoot } from './root.proto';
export { default as comboboxInput } from './input.proto';
export { default as comboboxContent, type ComboboxContentProps } from './content.proto';
export { default as comboboxItem } from './item.proto';
export { default as comboboxEmpty } from './empty.proto';
export { default as comboboxTrigger, type ComboboxTriggerProps } from './trigger.proto';
export { default as comboboxChips } from './chips.proto';
export { default as comboboxChip } from './chip.proto';
export { default as comboboxChipRemove } from './chip-remove.proto';

const grouping = createLiquidGlassSearchGrouping({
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
  ComboboxContentExposes,
  ComboboxItemProps,
  ComboboxItemExposes,
  ComboboxEmptyProps,
  ComboboxEmptyExposes,
  ComboboxTriggerExposes,
  ComboboxGroupProps,
  ComboboxGroupExposes,
  ComboboxLabelProps,
  ComboboxLabelExposes,
  ComboboxSeparatorProps,
  ComboboxSeparatorExposes,
  ComboboxChipsProps,
  ComboboxChipsExposes,
  ComboboxChipProps,
  ComboboxChipExposes,
  ComboboxChipRemoveProps,
  ComboboxChipRemoveExposes,
} from '@proto.ui/prototypes-base/combobox';
