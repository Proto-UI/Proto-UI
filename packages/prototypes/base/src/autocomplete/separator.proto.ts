import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupSeparator } from '../search-primitives/authoring';
import { AUTOCOMPLETE_FAMILY } from '../search-primitives/identities';

export const asAutocompleteSeparator: AsHook<void> = defineAsHook({
  name: 'as-autocomplete-separator',
  setup(def) {
    setupSeparator(def, AUTOCOMPLETE_FAMILY);
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

export default definePrototype({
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
  name: 'base-autocomplete-separator',
  setup() {
    asAutocompleteSeparator();
    return () => null;
  },
});
