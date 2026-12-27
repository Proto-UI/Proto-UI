import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLiveRegionRoot } from '@proto.ui/prototypes-base/live-region/proto';

const ROOT_SURFACE_TOKENS = 'min-w-0 max-w-full text-foreground';

/** Proto extension, not an upstream Shadcn component or a notification owner. */
export const liveRegionRoot = definePrototype({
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
  name: 'shadcn-live-region-root',
  setup(def) {
    asLiveRegionRoot();
    def.rule({ when: () => true, style: tw(ROOT_SURFACE_TOKENS) });
    return (r) => r.slot();
  },
});

export default liveRegionRoot;
