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
  name: 'base-autocomplete-separator',
  setup() {
    asAutocompleteSeparator();
    return () => null;
  },
});
