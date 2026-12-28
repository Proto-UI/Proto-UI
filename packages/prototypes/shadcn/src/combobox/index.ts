import type { Prototype } from '@proto.ui/core';
import type * as Contracts from './types';
import comboboxEmptyProto from './empty.proto';
import comboboxTriggerProto from './trigger.proto';
import comboboxGroupProto from './group.proto';
import comboboxLabelProto from './label.proto';
import comboboxSeparatorProto from './separator.proto';
import comboboxChipsProto from './chips.proto';
import comboboxChipRemoveProto from './chip-remove.proto';
import {
  type ShadcnSearchGroupProps,
  type ShadcnSearchLabelProps,
  type ShadcnSearchSeparatorProps,
} from '../search-extensions';

export { default as comboboxRoot } from './root.proto';
export { default as comboboxInput } from './input.proto';
export { default as comboboxContent } from './content.proto';
export { default as comboboxItem } from './item.proto';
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
export { default as comboboxChip } from './chip.proto';
export const comboboxChipRemove = comboboxChipRemoveProto as Prototype<
  Contracts.ComboboxChipRemoveProps,
  Contracts.ComboboxChipRemoveExposes
>;

export const comboboxGroup = comboboxGroupProto as Prototype<
  ShadcnSearchGroupProps,
  import('@proto.ui/prototypes-base/combobox').ComboboxGroupExposes
>;
export const comboboxLabel = comboboxLabelProto as Prototype<
  ShadcnSearchLabelProps,
  import('@proto.ui/prototypes-base/combobox').ComboboxLabelExposes
>;
export const comboboxSeparator = comboboxSeparatorProto as Prototype<
  ShadcnSearchSeparatorProps,
  import('@proto.ui/prototypes-base/combobox').ComboboxSeparatorExposes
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
} from './types';
export type { ComboboxChipsProps, ComboboxChipsExposes } from './types';
export type { ComboboxChipProps, ComboboxChipExposes } from './chip.proto';
export type { ComboboxChipRemoveProps, ComboboxChipRemoveExposes } from './types';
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
