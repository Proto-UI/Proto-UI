import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';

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
  name: 'brutalist-virtual-list-content',
  setup(def) {
    asVirtualListContent();
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground font-sans font-medium relative'),
    });
    return (r) => r.slot();
  },
});

export { virtualListContent as brutalistVirtualListContent };
export default virtualListContent;
