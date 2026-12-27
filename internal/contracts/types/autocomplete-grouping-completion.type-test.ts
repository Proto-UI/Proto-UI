import { definePrototype } from '@proto.ui/core';
import {
  AUTOCOMPLETE_FAMILY,
  AUTOCOMPLETE_GROUP_FAMILY,
  applyCompletionText,
  asAutocompleteGroup,
  asAutocompleteLabel,
  asAutocompleteRoot,
  asAutocompleteSeparator,
  asAutocompleteTextarea,
  autocompleteGroup,
  autocompleteLabel,
  autocompleteRoot,
  autocompleteSeparator,
  autocompleteTextarea,
  resolveCompletionTarget,
} from '@proto.ui/prototypes-base';
import type {
  AutocompleteCompletionMode,
  AutocompleteCompletionTarget,
  AutocompleteGroupAsHookContract,
  AutocompleteGroupExposes,
  AutocompleteGroupProps,
  AutocompleteItemProps,
  AutocompleteLabelAsHookContract,
  AutocompleteLabelExposes,
  AutocompleteLabelProps,
  AutocompleteRootAsHookContract,
  AutocompleteRootExposes,
  AutocompleteRootProps,
  AutocompleteSeparatorAsHookContract,
  AutocompleteSeparatorExposes,
  AutocompleteSeparatorProps,
  AutocompleteTextareaAsHookContract,
  AutocompleteTextareaExposes,
  AutocompleteTextareaProps,
  ResolvedCompletionTarget,
} from '@proto.ui/prototypes-base/autocomplete';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Assert<T extends true> = T;

type PublicAutocompleteContractChecks = [
  Assert<Equal<AutocompleteCompletionMode, 'list' | 'inline' | 'both' | 'none'>>,
  Assert<Equal<AutocompleteCompletionTarget, 'input' | 'token'>>,
  Assert<Equal<AutocompleteRootProps['completionMode'], AutocompleteCompletionMode | undefined>>,
  Assert<
    Equal<AutocompleteRootProps['completionTarget'], AutocompleteCompletionTarget | undefined>
  >,
  Assert<Equal<AutocompleteItemProps['completionText'], string | undefined>>,
  Assert<Equal<AutocompleteGroupProps, {}>>,
  Assert<Equal<AutocompleteLabelProps, {}>>,
  Assert<Equal<AutocompleteLabelExposes, {}>>,
  Assert<Equal<AutocompleteLabelAsHookContract, {}>>,
  Assert<Equal<AutocompleteSeparatorProps, {}>>,
  Assert<Equal<AutocompleteSeparatorExposes, {}>>,
  Assert<Equal<AutocompleteSeparatorAsHookContract, {}>>,
  Assert<Equal<keyof AutocompleteGroupExposes, 'visible'>>,
  Assert<Equal<keyof AutocompleteGroupAsHookContract['state'], 'visible'>>,
  Assert<
    Equal<
      keyof AutocompleteRootAsHookContract['state'],
      | 'value'
      | 'inputValue'
      | 'open'
      | 'visibleCount'
      | 'completionQuery'
      | 'activeCompletion'
      | 'completionPreview'
    >
  >,
];

const targetSample: ResolvedCompletionTarget = resolveCompletionTarget(
  'hi @a',
  5,
  'token',
  ' ',
  '@'
);
const completedSample: string = applyCompletionText('hi @a', targetSample, '@alice');
void [
  AUTOCOMPLETE_FAMILY,
  AUTOCOMPLETE_GROUP_FAMILY,
  autocompleteRoot,
  autocompleteTextarea,
  autocompleteGroup,
  autocompleteLabel,
  autocompleteSeparator,
  completedSample,
];

definePrototype<AutocompleteRootProps, AutocompleteRootExposes>({
  rootSurface: { 'resolution': { 'kind': 'host' }, 'layout': { 'kind': 'neutral' } },
  name: 'typed-autocomplete-root',
  setup() {
    asAutocompleteRoot();
  },
});
definePrototype<AutocompleteTextareaProps, AutocompleteTextareaExposes>({
  rootSurface: {
    'resolution': { 'kind': 'declared', 'tag': 'textarea' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'inline-block',
        'vue3': 'inline-block',
        'vue2': 'inline-block',
        'web-components': 'inline-block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'typed-autocomplete-textarea',
  modules: asAutocompleteTextarea.modules,
  setup() {
    asAutocompleteTextarea();
    return () => null;
  },
});
definePrototype<AutocompleteGroupProps, AutocompleteGroupExposes>({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'typed-autocomplete-group',
  setup() {
    asAutocompleteGroup();
  },
});
definePrototype<AutocompleteLabelProps, AutocompleteLabelExposes>({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'typed-autocomplete-label',
  setup() {
    asAutocompleteLabel();
  },
});
definePrototype<AutocompleteSeparatorProps, AutocompleteSeparatorExposes>({
  rootSurface: {
    'resolution': { 'kind': 'host' },
    'layout': {
      'kind': 'explicit',
      'targets': {
        'react': 'block',
        'vue3': 'block',
        'vue2': 'block',
        'web-components': 'block',
        'gpui': 'box',
        'flutter': 'box',
      },
    },
  },
  name: 'typed-autocomplete-separator',
  setup() {
    asAutocompleteSeparator();
    return () => null;
  },
});

export type { AutocompleteTextareaAsHookContract, PublicAutocompleteContractChecks };
