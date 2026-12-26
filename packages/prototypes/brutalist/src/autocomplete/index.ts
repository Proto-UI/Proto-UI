import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '@proto.ui/prototypes-base/autocomplete';
import autocompleteEmptyProto from './empty.proto';
import autocompleteTriggerProto from './trigger.proto';
import {
  asAutocompleteGroup,
  asAutocompleteLabel,
  asAutocompleteSeparator,
} from '@proto.ui/prototypes-base/autocomplete';
import { createBrutalistSearchGrouping } from '../search-extensions';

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

const grouping = createBrutalistSearchGrouping({
  slug: 'autocomplete',
  hooks: {
    group: asAutocompleteGroup,
    label: asAutocompleteLabel,
    separator: asAutocompleteSeparator,
  },
});
export const autocompleteGroup = grouping.group;
export const autocompleteLabel = grouping.label;
export const autocompleteSeparator = grouping.separator;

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
