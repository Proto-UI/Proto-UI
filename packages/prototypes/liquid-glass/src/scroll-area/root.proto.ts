import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';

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
  name: 'liquid-glass-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    // Content boundary only: never place Liquid Glass material on the scroll
    // container itself so floating glass bars never stack glass-on-glass.
    def.rule({
      when: () => true,
      style: tw('relative min-h-0 min-w-0 overflow-hidden text-foreground font-sans'),
    });
    return (r) => r.slot();
  },
});

export default scrollAreaRoot;
