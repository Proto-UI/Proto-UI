import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupLabel } from '../search-primitives/authoring';
import { AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_GROUP_FAMILY } from '../search-primitives/identities';

export const asAutocompleteLabel: AsHook<void> = defineAsHook({
  name: 'as-autocomplete-label',
  setup(def) {
    setupLabel(def, AUTOCOMPLETE_FAMILY, AUTOCOMPLETE_GROUP_FAMILY);
  },
  projectHandle() {
    return {
      render: (renderer: { r: { slot(): unknown } }) => [renderer.r.slot()],
    } as unknown as void;
  },
});

export default definePrototype({
  name: 'base-autocomplete-label',
  setup() {
    asAutocompleteLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
