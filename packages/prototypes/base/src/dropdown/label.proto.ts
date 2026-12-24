import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { DROPDOWN_FAMILY, DROPDOWN_GROUP_FAMILY } from './authoring';

export const asDropdownLabel: AsHook<void> = defineAsHook({
  name: 'as-dropdown-label',
  setup(def) {
    def.anatomy.claim(DROPDOWN_FAMILY, { role: 'label' });
    def.anatomy.claim(DROPDOWN_GROUP_FAMILY, { role: 'label' });
    asAccessible().part(DROPDOWN_GROUP_FAMILY, { key: 'label' });
  },
});

const dropdownLabel = definePrototype({
  name: 'base-dropdown-label',
  setup() {
    asDropdownLabel();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownLabel;
