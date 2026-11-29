import {
  asAutocompleteGroup,
  asAutocompleteLabel,
  asAutocompleteSeparator,
} from '@proto.ui/prototypes-base/autocomplete';
import { createLiquidGlassSearchGrouping } from '../search-extensions';

export { default as autocompleteRoot } from './root.proto';
export { default as autocompleteInput } from './input.proto';
export { default as autocompleteTextarea } from './textarea.proto';
export { default as autocompleteContent } from './content.proto';
export { default as autocompleteItem } from './item.proto';
export { default as autocompleteEmpty } from './empty.proto';
export { default as autocompleteTrigger } from './trigger.proto';

const grouping = createLiquidGlassSearchGrouping({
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
} from '@proto.ui/prototypes-base/autocomplete';
export type { AutocompleteTextareaProps, AutocompleteTextareaExposes } from './textarea.proto';
