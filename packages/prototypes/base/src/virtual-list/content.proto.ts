import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { VIRTUAL_LIST_FAMILY } from './authoring';

export const asVirtualListContent: AsHook<void> = defineAsHook({
  name: 'as-virtual-list-content',
  setup(def) {
    def.anatomy.claim(VIRTUAL_LIST_FAMILY, { role: 'content' });
    asAccessible().role('list');
  },
});

export const virtualListContent = definePrototype({
  name: 'base-virtual-list-content',
  setup() {
    asVirtualListContent();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default virtualListContent;
