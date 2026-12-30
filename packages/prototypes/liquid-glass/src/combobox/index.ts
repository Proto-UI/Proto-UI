import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/combobox';
import comboboxRootProto from './root.proto';
import comboboxInputProto from './input.proto';
import comboboxContentProto, { type ComboboxContentProps } from './content.proto';
import comboboxItemProto from './item.proto';
import comboboxChipProto from './chip.proto';
import comboboxEmptyProto from './empty.proto';
import type { ComboboxTriggerProps } from './trigger.proto';
import comboboxTriggerProto from './trigger.proto';
import comboboxGroupProto from './group.proto';
import comboboxLabelProto from './label.proto';
import comboboxSeparatorProto from './separator.proto';
import comboboxChipsProto from './chips.proto';
import comboboxChipRemoveProto from './chip-remove.proto';

export const comboboxRoot = comboboxRootProto as Prototype<
  Contracts.ComboboxRootProps,
  Contracts.ComboboxRootExposes
>;
export const comboboxInput = comboboxInputProto as Prototype<
  Contracts.ComboboxInputProps,
  Contracts.ComboboxInputExposes
>;
export const comboboxContent = comboboxContentProto as Prototype<
  ComboboxContentProps,
  Contracts.ComboboxContentExposes
>;
export const comboboxItem = comboboxItemProto as Prototype<
  Contracts.ComboboxItemProps,
  Contracts.ComboboxItemExposes
>;
export const comboboxEmpty = comboboxEmptyProto as Prototype<
  Contracts.ComboboxEmptyProps,
  Contracts.ComboboxEmptyExposes
>;
export const comboboxTrigger = comboboxTriggerProto as Prototype<
  ComboboxTriggerProps,
  Contracts.ComboboxTriggerExposes
>;
export type { ComboboxTriggerProps, ComboboxContentProps };
export const comboboxChips = comboboxChipsProto as Prototype<
  Contracts.ComboboxChipsProps,
  Contracts.ComboboxChipsExposes
>;
export const comboboxChip = comboboxChipProto as Prototype<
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

export { comboboxRootProto as default };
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
