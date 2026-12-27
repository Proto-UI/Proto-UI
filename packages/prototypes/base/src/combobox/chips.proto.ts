import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupChips } from '../search-primitives/authoring';
import { COMBOBOX_FAMILY, COMBOBOX_CONTEXT } from '../search-primitives/identities';

export const asComboboxChips = defineAsHook({
  name: 'as-combobox-chips',
  setup(def) {
    return setupChips(def, COMBOBOX_FAMILY, COMBOBOX_CONTEXT);
  },
});

export default definePrototype({
  name: 'base-combobox-chips',
  setup() {
    asComboboxChips();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
