import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/combobox';
import comboboxEmptyProto from './empty.proto';
import type { ComboboxTriggerProps } from './trigger.proto';
import comboboxTriggerProto from './trigger.proto';
import comboboxLabelProto from './label.proto';
import comboboxSeparatorProto from './separator.proto';
import comboboxChipsProto from './chips.proto';
import comboboxChipRemoveProto from './chip-remove.proto';
import { asComboboxGroup } from '@proto.ui/prototypes-base/combobox';
import { createLiquidGlassSearchGroup } from '../search-extensions';

export { default as comboboxRoot } from './root.proto';
export { default as comboboxInput } from './input.proto';
export { default as comboboxContent, type ComboboxContentProps } from './content.proto';
export { default as comboboxItem } from './item.proto';
export const comboboxEmpty = comboboxEmptyProto as Prototype<
  Contracts.ComboboxEmptyProps,
  Contracts.ComboboxEmptyExposes
>;
export const comboboxTrigger = comboboxTriggerProto as Prototype<
  ComboboxTriggerProps,
  Contracts.ComboboxTriggerExposes
>;
export type { ComboboxTriggerProps };
export const comboboxChips = comboboxChipsProto as Prototype<
  Contracts.ComboboxChipsProps,
  Contracts.ComboboxChipsExposes
>;
export { default as comboboxChip } from './chip.proto';
export const comboboxChipRemove = comboboxChipRemoveProto as Prototype<
  Contracts.ComboboxChipRemoveProps,
  Contracts.ComboboxChipRemoveExposes
>;

export const comboboxGroup = createLiquidGlassSearchGroup('combobox', asComboboxGroup);
export const comboboxLabel = comboboxLabelProto as Prototype<
  Contracts.ComboboxLabelProps,
  Contracts.ComboboxLabelExposes
>;
export const comboboxSeparator = comboboxSeparatorProto as Prototype<
  Contracts.ComboboxSeparatorProps,
  Contracts.ComboboxSeparatorExposes
>;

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
