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
  name: 'base-virtual-list-content',
  setup() {
    asVirtualListContent();
    return (r) => r.slot();
  },
});

export default virtualListContent;
