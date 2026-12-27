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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-autocomplete-empty',
  setup() {
    asAutocompleteEmpty();
    return (r) => r.slot();
  },
});
