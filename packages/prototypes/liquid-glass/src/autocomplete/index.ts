import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/autocomplete';
import autocompleteRootProto from './root.proto';
import autocompleteInputProto from './input.proto';
import autocompleteTextareaProto from './textarea.proto';
import autocompleteContentProto, { type LiquidGlassAutocompleteContentProps } from './content.proto';
import autocompleteItemProto from './item.proto';
import autocompleteEmptyProto from './empty.proto';
import type { LiquidGlassAutocompleteTriggerProps } from './trigger.proto';
import autocompleteTriggerProto from './trigger.proto';
import autocompleteGroupProto from './group.proto';
import autocompleteLabelProto from './label.proto';
import autocompleteSeparatorProto from './separator.proto';

export const autocompleteRoot = autocompleteRootProto as Prototype<
  Contracts.AutocompleteRootProps,
  Contracts.AutocompleteRootExposes
>;
export const autocompleteInput = autocompleteInputProto as Prototype<
  Contracts.AutocompleteInputProps,
  Contracts.AutocompleteInputExposes
>;
export const autocompleteTextarea = autocompleteTextareaProto as Prototype<
  Contracts.AutocompleteTextareaProps,
  Contracts.AutocompleteTextareaExposes
>;
export const autocompleteContent = autocompleteContentProto as Prototype<
  LiquidGlassAutocompleteContentProps,
  Contracts.AutocompleteContentExposes
>;
export const autocompleteItem = autocompleteItemProto as Prototype<
  Contracts.AutocompleteItemProps,
  Contracts.AutocompleteItemExposes
>;
export const autocompleteEmpty = autocompleteEmptyProto as Prototype<
  Contracts.AutocompleteEmptyProps,
  Contracts.AutocompleteEmptyExposes
>;
export const autocompleteTrigger = autocompleteTriggerProto as Prototype<
  LiquidGlassAutocompleteTriggerProps,
  Contracts.AutocompleteTriggerExposes
>;

export const autocompleteGroup = autocompleteGroupProto as Prototype<
  Contracts.AutocompleteGroupProps,
  Contracts.AutocompleteGroupExposes
>;
export const autocompleteLabel = autocompleteLabelProto as Prototype<
  Contracts.AutocompleteLabelProps,
  Contracts.AutocompleteLabelExposes
>;
export const autocompleteSeparator = autocompleteSeparatorProto as Prototype<
  Contracts.AutocompleteSeparatorProps,
  Contracts.AutocompleteSeparatorExposes
>;

export { autocompleteRootProto as default };
export type {
  AutocompleteRootProps,
  AutocompleteRootExposes,
  AutocompleteInputProps,
  AutocompleteInputExposes,
  AutocompleteContentProps,
  AutocompleteContentExposes,
  AutocompleteItemProps,
  AutocompleteItemExposes,
  AutocompleteEmptyProps,
  AutocompleteEmptyExposes,
  AutocompleteTriggerProps,
  AutocompleteTriggerExposes,
  AutocompleteTextareaProps,
  AutocompleteTextareaExposes,
  AutocompleteGroupProps,
  AutocompleteGroupExposes,
  AutocompleteLabelProps,
  AutocompleteLabelExposes,
  AutocompleteSeparatorProps,
  AutocompleteSeparatorExposes,
} from '@proto.ui/prototypes-base/autocomplete';
