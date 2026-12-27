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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-dropdown-label',
  setup() {
    asDropdownLabel();
    return (r) => r.slot();
  },
});

export default dropdownLabel;
