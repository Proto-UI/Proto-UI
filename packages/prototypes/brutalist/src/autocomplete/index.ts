import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/autocomplete';
import autocompleteEmptyProto from './empty.proto';
import autocompleteTriggerProto from './trigger.proto';
import autocompleteLabelProto from './label.proto';
import autocompleteSeparatorProto from './separator.proto';
import { asAutocompleteGroup } from '@proto.ui/prototypes-base/autocomplete';
import { createBrutalistSearchGroup } from '../search-extensions';

export { default as autocompleteRoot } from './root.proto';
export { default as autocompleteInput } from './input.proto';
export { default as autocompleteTextarea } from './textarea.proto';
export { default as autocompleteContent } from './content.proto';
export { default as autocompleteItem } from './item.proto';
export const autocompleteEmpty = autocompleteEmptyProto as Prototype<
  Contracts.AutocompleteEmptyProps,
  Contracts.AutocompleteEmptyExposes
>;
export const autocompleteTrigger = autocompleteTriggerProto as Prototype<
  Contracts.AutocompleteTriggerProps,
  Contracts.AutocompleteTriggerExposes
>;

export const autocompleteGroup = createBrutalistSearchGroup('autocomplete', asAutocompleteGroup);
export const autocompleteLabel = autocompleteLabelProto as Prototype<
  Contracts.AutocompleteLabelProps,
  Contracts.AutocompleteLabelExposes
>;
export const autocompleteSeparator = autocompleteSeparatorProto as Prototype<
  Contracts.AutocompleteSeparatorProps,
  Contracts.AutocompleteSeparatorExposes
>;

export { default } from './root.proto';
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
  AutocompleteGroupProps,
  AutocompleteGroupExposes,
  AutocompleteLabelProps,
  AutocompleteLabelExposes,
  AutocompleteSeparatorProps,
  AutocompleteSeparatorExposes,
  AutocompleteTextareaProps,
  AutocompleteTextareaExposes,
} from '@proto.ui/prototypes-base/autocomplete';
