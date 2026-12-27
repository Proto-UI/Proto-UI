import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asVirtualListContent } from '@proto.ui/prototypes-base/virtual-list/content/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export const virtualListContent = definePrototype({
  name: 'shadcn-virtual-list-content',
  rootSurface: {
    resolution: {
      kind: 'host',
    },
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
  setup(def) {
    asVirtualListContent();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground relative'),
    });
    return (r) => r.slot();
  },
});

export { virtualListContent as shadcnVirtualListContent };
export default virtualListContent;
