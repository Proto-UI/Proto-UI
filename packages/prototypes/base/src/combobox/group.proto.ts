import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupGroup, projectGroup } from '../search-primitives/authoring';
import {
  COMBOBOX_FAMILY,
  COMBOBOX_GROUP_FAMILY,
  COMBOBOX_CONTEXT,
} from '../search-primitives/identities';

export const asComboboxGroup = defineAsHook({
  name: 'as-combobox-group',
  setup(def) {
    return setupGroup(def, COMBOBOX_FAMILY, COMBOBOX_GROUP_FAMILY, COMBOBOX_CONTEXT);
  },
  projectHandle: projectGroup,
});

export default definePrototype({
  name: 'base-combobox-group',
  setup() {
    asComboboxGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
