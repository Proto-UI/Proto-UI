import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaRoot } from '@proto.ui/prototypes-base/scroll-area/root/proto';

export const BrutalistScrollAreaRoot = definePrototype({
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
  name: 'brutalist-scroll-area-root',
  setup(def) {
    asScrollAreaRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative block overflow-hidden rounded-base border-2 border-foreground bg-background text-foreground font-sans font-medium'
      ),
    });
    return (r) => r.slot();
  },
});

export default BrutalistScrollAreaRoot;
