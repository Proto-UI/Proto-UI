import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { FIELD_FAMILY } from './authoring';

// The family admits one Description per Root, so a second one is rejected by anatomy.
export const asFieldDescription: AsHook<void> = defineAsHook({
  name: 'as-field-description',
  setup(def) {
    def.anatomy.claim(FIELD_FAMILY, { role: 'description' });
    asAccessible().part(FIELD_FAMILY, { key: 'description' });
  },
});

const fieldDescription = definePrototype({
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
  name: 'base-field-description',
  setup() {
    asFieldDescription();
    return (r) => r.slot();
  },
});

export default fieldDescription;
