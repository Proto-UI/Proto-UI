import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const scrollAreaRoot = definePrototype({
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
  name: 'shadcn-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    setupShadcnStyleScope04(def);
    def.rule({ when: () => true, style: tw('relative overflow-hidden') });
    return (r) => r.slot();
  },
});

export default scrollAreaRoot;
