import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SELECT_FAMILY, SELECT_GROUP_FAMILY } from './authoring';

export const asSelectGroup: AsHook<void> = defineAsHook({
  name: 'as-select-group',
  setup(def) {
    def.anatomy.claim(SELECT_FAMILY, { role: 'group' });
    def.anatomy.claim(SELECT_GROUP_FAMILY, { role: 'root' });
    const accessible = asAccessible();
    accessible.role('group');
    accessible.relation('labelledBy', {
      target: { kind: 'part', family: SELECT_GROUP_FAMILY, role: 'label', key: 'label' },
    });
  },
});

const selectGroup = definePrototype({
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
  name: 'base-select-group',
  setup() {
    asSelectGroup();
    return (r) => r.slot();
  },
});

export default selectGroup;
