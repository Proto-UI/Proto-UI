import type { AsHookCaller, Prototype } from '@proto.ui/core';
import type * as Contracts from '../search-primitives/types';
import autocompleteEmptyProto from './empty.proto';
import autocompleteTriggerProto from './trigger.proto';
import autocompleteGroupProto, {
  asAutocompleteGroup as asAutocompleteGroupProto,
} from './group.proto';
import autocompleteLabelProto, {
  asAutocompleteLabel as asAutocompleteLabelProto,
} from './label.proto';
import autocompleteSeparatorProto, {
  asAutocompleteSeparator as asAutocompleteSeparatorProto,
} from './separator.proto';
import { createSearchFamily } from '../search-primitives/family';
import {
  AUTOCOMPLETE_FAMILY,
  AUTOCOMPLETE_GROUP_FAMILY,
  AUTOCOMPLETE_CONTEXT,
} from '../search-primitives/identities';
const protocol = createSearchFamily('autocomplete', 'autocomplete', {
  family: AUTOCOMPLETE_FAMILY,
  groupScopeFamily: AUTOCOMPLETE_GROUP_FAMILY,
  context: AUTOCOMPLETE_CONTEXT,
});
export { AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_GROUP_FAMILY };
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
export const autocompleteGroup = autocompleteGroupProto as Prototype<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes
>;
export const asAutocompleteGroup = asAutocompleteGroupProto as unknown as AsHookCaller<
  Contracts.SearchGroupProps,
  Contracts.SearchGroupExposes,
  Contracts.SearchGroupAsHookContract
>;
export const autocompleteLabel = autocompleteLabelProto as Prototype<
  Contracts.SearchLabelProps,
  Contracts.SearchLabelExposes
>;
export const asAutocompleteLabel = asAutocompleteLabelProto as unknown as AsHookCaller<
  Contracts.SearchLabelProps,
  Contracts.SearchLabelExposes,
  Contracts.SearchLabelAsHookContract
>;
export const autocompleteSeparator = autocompleteSeparatorProto as Prototype<
  Contracts.SearchSeparatorProps,
  Contracts.SearchSeparatorExposes
>;
export const asAutocompleteSeparator = asAutocompleteSeparatorProto as unknown as AsHookCaller<
  Contracts.SearchSeparatorProps,
  Contracts.SearchSeparatorExposes,
  Contracts.SearchSeparatorAsHookContract
>;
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
