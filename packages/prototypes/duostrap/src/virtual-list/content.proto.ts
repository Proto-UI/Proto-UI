import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';

export const virtualListContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-virtual-list-content',
  setup(def) {
    asVirtualListContent();
    def.rule({
      when: () => true,
      style: tw('relative min-w-0 min-h-0 text-inherit'),
    });
    return (r) => r.slot();
  },
});

export { virtualListContent as duostrapVirtualListContent };
export default virtualListContent;
