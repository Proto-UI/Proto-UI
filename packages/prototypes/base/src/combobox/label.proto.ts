import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupLabel } from '../search-primitives/authoring';
import { COMBOBOX_FAMILY, COMBOBOX_GROUP_FAMILY } from '../search-primitives/identities';

export const asComboboxLabel: AsHook<void> = defineAsHook({
  name: 'as-combobox-label',
  setup(def) {
    setupLabel(def, COMBOBOX_FAMILY, COMBOBOX_GROUP_FAMILY);
  },
});

export default definePrototype({
  name: 'base-combobox-label',
  setup() {
    asComboboxLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
