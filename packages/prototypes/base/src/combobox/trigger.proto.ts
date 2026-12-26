import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupTrigger } from '../search-primitives/authoring';
import { COMBOBOX_CONTEXT, COMBOBOX_FAMILY } from '../search-primitives/identities';

export type { SearchTriggerProps as ComboboxTriggerProps } from '../search-primitives/authoring';

export const asComboboxTrigger = defineAsHook({
  name: 'as-combobox-trigger',
  setup(def) {
    return setupTrigger(def, COMBOBOX_FAMILY, COMBOBOX_CONTEXT);
  },
});

export default definePrototype({
  name: 'base-combobox-trigger',
  setup() {
    asComboboxTrigger();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
