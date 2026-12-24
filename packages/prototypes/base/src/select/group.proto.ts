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
  name: 'base-select-group',
  setup() {
    asSelectGroup();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectGroup;
