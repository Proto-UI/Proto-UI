import { defineAsHook, definePrototype } from '@proto.ui/core/authoring';
import { setupEmpty } from '../search-primitives/authoring';
import { COMBOBOX_CONTEXT, COMBOBOX_FAMILY } from '../search-primitives/identities';

export const asComboboxEmpty = defineAsHook({
  name: 'as-combobox-empty',
  setup(def) {
    return setupEmpty(def, COMBOBOX_FAMILY, COMBOBOX_CONTEXT);
  },
});

export default definePrototype({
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
  name: 'base-combobox-empty',
  setup() {
    asComboboxEmpty();
    return (r) => r.slot();
  },
});
