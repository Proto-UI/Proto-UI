import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupSeparator } from '../search-primitives/authoring';
import { COMBOBOX_FAMILY } from '../search-primitives/identities';

export const asComboboxSeparator: AsHook<void> = defineAsHook({
  name: 'as-combobox-separator',
  setup(def) {
    setupSeparator(def, COMBOBOX_FAMILY);
  },
  projectHandle() {
    return { render: () => null } as unknown as void;
  },
});

export default definePrototype({
  name: 'base-combobox-separator',
  setup() {
    asComboboxSeparator();
    return () => null;
  },
});
