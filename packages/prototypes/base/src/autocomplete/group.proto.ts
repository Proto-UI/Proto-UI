import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupGroup, projectGroup } from '../search-primitives/authoring';
import {
  AUTOCOMPLETE_FAMILY,
  AUTOCOMPLETE_GROUP_FAMILY,
  AUTOCOMPLETE_CONTEXT,
} from '../search-primitives/identities';

export const asAutocompleteGroup = defineAsHook({
  name: 'as-autocomplete-group',
  setup(def) {
    return setupGroup(def, AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_GROUP_FAMILY, AUTOCOMPLETE_CONTEXT);
  },
  projectHandle: projectGroup,
});

export default definePrototype({
  name: 'base-autocomplete-group',
  setup() {
    asAutocompleteGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
