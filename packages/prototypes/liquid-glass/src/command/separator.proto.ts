import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandSeparator } from '@proto.ui/prototypes-base/command/separator/proto';

export default definePrototype({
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
  name: 'liquid-glass-command-separator',
  setup(def) {
    asCommandSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-2 my-1 h-px bg-border'),
    });
    return () => null;
  },
});
