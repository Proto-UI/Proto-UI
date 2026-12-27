import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY, SELECT_GROUP_FAMILY } from './authoring';

export const asSelectLabel: AsHook<void> = defineAsHook({
  name: 'as-select-label',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'label' });
    def.anatomy.claim(SELECT_GROUP_FAMILY, { role: 'label' });
    asAccessible().part(SELECT_GROUP_FAMILY, { key: 'label' });
  },
});

const selectLabel = definePrototype({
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
  name: 'base-select-label',
  setup() {
    asSelectLabel();
    return (r) => r.slot();
  },
});

export default selectLabel;
