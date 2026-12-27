import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLiveRegionRoot } from '@proto.ui/prototypes-base/live-region/proto';

// Semantic-only Proto extension; there is no upstream Neo live-region component
// to pin. Base owns role/aria-live/aria-atomic projection and the authored slot
// stays the announcement payload, so this layer adds only the restrained
// family ink and bounded width ordinary content chrome (P-BRUTALIST-LIVE-REGION-VISUAL-GRAMMAR).
const ROOT_SURFACE_TOKENS = 'min-w-0 max-w-full text-foreground';

const liveRegionRoot = definePrototype({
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
  name: 'brutalist-live-region-root',
  setup(def) {
    // P-BRUTALIST-LIVE-REGION-BASE-INHERITANCE: one inherited semantic owner;
    // no focus, event, command, selection, accessible-name override, or
    // notification channel is added here.
    asLiveRegionRoot();
    def.rule({ when: () => true, style: tw(ROOT_SURFACE_TOKENS) });
    return (r) => r.slot();
  },
});

export default liveRegionRoot;
