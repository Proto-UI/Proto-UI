import type { Prototype } from '@proto.ui/core';
import type * as Contracts from '../search-primitives/types';
import autocompleteEmptyProto from './empty.proto';
import autocompleteTriggerProto from './trigger.proto';
import { createSearchFamily } from '../search-primitives/family';
import { AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_CONTEXT } from '../search-primitives/identities';
const protocol = createSearchFamily('autocomplete', 'autocomplete', {
  family: AUTOCOMPLETE_FAMILY,
  context: AUTOCOMPLETE_CONTEXT,
});
export { AUTOCOMPLETE_FAMILY };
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
export const autocompleteEmpty = autocompleteEmptyProto as Prototype<
  Contracts.SearchEmptyProps,
  Contracts.SearchEmptyExposes
>;
export { asAutocompleteEmpty } from './empty.proto';
export const autocompleteTrigger = autocompleteTriggerProto as Prototype<
  Contracts.SearchTriggerProps,
  Contracts.SearchTriggerExposes
>;
export { asAutocompleteTrigger } from './trigger.proto';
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
