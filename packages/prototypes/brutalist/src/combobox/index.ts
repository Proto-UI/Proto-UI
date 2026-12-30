import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/combobox';
import comboboxEmptyProto from './empty.proto';
import comboboxTriggerProto from './trigger.proto';
import comboboxGroupProto from './group.proto';
import comboboxLabelProto from './label.proto';
import comboboxSeparatorProto from './separator.proto';
import comboboxChipsProto from './chips.proto';
import comboboxChipRemoveProto from './chip-remove.proto';
import comboboxItemProto from './item.proto';
import comboboxChipProto from './chip.proto';

export { default as comboboxRoot } from './root.proto';
export { default as comboboxInput } from './input.proto';
export { default as comboboxContent } from './content.proto';
export const comboboxItem = comboboxItemProto as unknown as Prototype<
  Contracts.ComboboxItemProps,
  Contracts.ComboboxItemExposes
>;
export const comboboxEmpty = comboboxEmptyProto as Prototype<
  Contracts.ComboboxEmptyProps,
  Contracts.ComboboxEmptyExposes
>;
export const comboboxTrigger = comboboxTriggerProto as Prototype<
  Contracts.ComboboxTriggerProps,
  Contracts.ComboboxTriggerExposes
>;
export const comboboxChips = comboboxChipsProto as Prototype<
  Contracts.ComboboxChipsProps,
  Contracts.ComboboxChipsExposes
>;
export const comboboxChip = comboboxChipProto as unknown as Prototype<
  Contracts.ComboboxChipProps,
  Contracts.ComboboxChipExposes
>;
export const comboboxChipRemove = comboboxChipRemoveProto as Prototype<
  Contracts.ComboboxChipRemoveProps,
  Contracts.ComboboxChipRemoveExposes
>;

export const comboboxGroup = comboboxGroupProto as Prototype<
  Contracts.ComboboxGroupProps,
  Contracts.ComboboxGroupExposes
>;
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
  ComboboxContentProps,
  ComboboxContentExposes,
  ComboboxItemProps,
  ComboboxItemExposes,
  ComboboxEmptyProps,
  ComboboxEmptyExposes,
  ComboboxTriggerProps,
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
