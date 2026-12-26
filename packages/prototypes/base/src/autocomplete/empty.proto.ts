import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupEmpty } from '../search-primitives/authoring';
import { AUTOCOMPLETE_CONTEXT, AUTOCOMPLETE_FAMILY } from '../search-primitives/identities';

export const asAutocompleteEmpty = defineAsHook({
  name: 'as-autocomplete-empty',
  setup(def) {
    return setupEmpty(def, AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_CONTEXT);
  },
});

export default definePrototype({
  name: 'base-autocomplete-empty',
  setup() {
    asAutocompleteEmpty();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
