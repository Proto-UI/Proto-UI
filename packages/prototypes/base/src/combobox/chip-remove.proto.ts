import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupChipRemove } from '../search-primitives/authoring';
import {
  COMBOBOX_FAMILY,
  COMBOBOX_CONTEXT,
  COMBOBOX_CHIP_CONTEXT,
} from '../search-primitives/identities';

export const asComboboxChipRemove = defineAsHook({
  name: 'as-combobox-chip-remove',
  setup(def) {
    return setupChipRemove(def, COMBOBOX_FAMILY, COMBOBOX_CONTEXT, COMBOBOX_CHIP_CONTEXT);
  },
});

export default definePrototype({
  name: 'base-combobox-chip-remove',
  setup() {
    asComboboxChipRemove();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
