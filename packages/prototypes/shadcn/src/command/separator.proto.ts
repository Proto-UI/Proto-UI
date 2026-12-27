import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandSeparator } from '@proto.ui/prototypes-base/command/separator/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-command-separator',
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
    asCommandSeparator();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('-mx-1 my-1 h-px bg-border'),
    });
    return () => null;
  },
});
