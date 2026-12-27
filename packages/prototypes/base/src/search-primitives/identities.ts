import { createAnatomyFamily, createContextKey } from '@proto.ui/core/authoring';
import {
  SEARCH_GROUP_SCOPE_SPEC,
  SEARCH_SPEC,
  type SearchChipContext,
  type SearchContext,
} from './authoring';

export const COMBOBOX_FAMILY = createAnatomyFamily('base-combobox', SEARCH_SPEC);
export const COMBOBOX_GROUP_FAMILY = createAnatomyFamily(
  'base-combobox-group-scope',
  SEARCH_GROUP_SCOPE_SPEC
);
export const COMBOBOX_CONTEXT = createContextKey<SearchContext>('base-combobox');
export const COMBOBOX_CHIP_CONTEXT = createContextKey<SearchChipContext>('base-combobox-chip');
export const AUTOCOMPLETE_FAMILY = createAnatomyFamily('base-autocomplete', SEARCH_SPEC);
export const AUTOCOMPLETE_GROUP_FAMILY = createAnatomyFamily(
  'base-autocomplete-group-scope',
  SEARCH_GROUP_SCOPE_SPEC
);
export const AUTOCOMPLETE_CONTEXT = createContextKey<SearchContext>('base-autocomplete');
export const COMMAND_FAMILY = createAnatomyFamily('base-command', SEARCH_SPEC);
export const COMMAND_GROUP_FAMILY = createAnatomyFamily(
  'base-command-group-scope',
  SEARCH_GROUP_SCOPE_SPEC
);
export const COMMAND_CONTEXT = createContextKey<SearchContext>('base-command');
