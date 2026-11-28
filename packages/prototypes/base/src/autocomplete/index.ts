import { createSearchFamily } from '../search-primitives/family';
const protocol = createSearchFamily('autocomplete', 'autocomplete');
export const AUTOCOMPLETE_FAMILY = protocol.family;
export const AUTOCOMPLETE_GROUP_FAMILY = protocol.groupScopeFamily;
export const autocompleteRoot = protocol.root;
export const asAutocompleteRoot = protocol.rootHook;
export const autocompleteInput = protocol.input;
export const asAutocompleteInput = protocol.inputHook;
export const autocompleteTextarea = protocol.textarea;
export const asAutocompleteTextarea = protocol.textareaHook;
export const autocompleteContent = protocol.content;
export const asAutocompleteContent = protocol.contentHook;
export const autocompleteItem = protocol.item;
export const asAutocompleteItem = protocol.itemHook;
export const autocompleteEmpty = protocol.empty;
export const asAutocompleteEmpty = protocol.emptyHook;
export const autocompleteTrigger = protocol.trigger;
export const asAutocompleteTrigger = protocol.triggerHook;
export const autocompleteGroup = protocol.group;
export const asAutocompleteGroup = protocol.groupHook;
export const autocompleteLabel = protocol.label;
export const asAutocompleteLabel = protocol.labelHook;
export const autocompleteSeparator = protocol.separator;
export const asAutocompleteSeparator = protocol.separatorHook;
export default autocompleteRoot;
export {
  resolveCompletionTarget,
  applyCompletionText,
  type ResolvedCompletionTarget,
} from '../search-primitives/family';
export type {
  SearchCompletionMode as AutocompleteCompletionMode,
  SearchCompletionTarget as AutocompleteCompletionTarget,
  AutocompleteRootProps,
  AutocompleteRootExposes,
  AutocompleteRootAsHookContract,
  SearchInputProps as AutocompleteInputProps,
  SearchInputExposes as AutocompleteInputExposes,
  SearchInputAsHookContract as AutocompleteInputAsHookContract,
  AutocompleteTextareaProps,
  AutocompleteTextareaExposes,
  AutocompleteTextareaAsHookContract,
  SearchContentProps as AutocompleteContentProps,
  SearchContentExposes as AutocompleteContentExposes,
  SearchContentAsHookContract as AutocompleteContentAsHookContract,
  AutocompleteItemProps,
  SearchItemExposes as AutocompleteItemExposes,
  SearchItemAsHookContract as AutocompleteItemAsHookContract,
  SearchEmptyProps as AutocompleteEmptyProps,
  SearchEmptyExposes as AutocompleteEmptyExposes,
  SearchEmptyAsHookContract as AutocompleteEmptyAsHookContract,
  SearchTriggerProps as AutocompleteTriggerProps,
  SearchTriggerExposes as AutocompleteTriggerExposes,
  SearchTriggerAsHookContract as AutocompleteTriggerAsHookContract,
  SearchGroupProps as AutocompleteGroupProps,
  SearchGroupExposes as AutocompleteGroupExposes,
  SearchGroupAsHookContract as AutocompleteGroupAsHookContract,
  SearchLabelProps as AutocompleteLabelProps,
  SearchLabelExposes as AutocompleteLabelExposes,
  SearchLabelAsHookContract as AutocompleteLabelAsHookContract,
  SearchSeparatorProps as AutocompleteSeparatorProps,
  SearchSeparatorExposes as AutocompleteSeparatorExposes,
  SearchSeparatorAsHookContract as AutocompleteSeparatorAsHookContract,
} from '../search-primitives/types';
