// Neutral content-region projection: family ink only, no optical material owner.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLiveRegionRoot } from '@proto.ui/prototypes-base/live-region/proto';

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
  name: 'liquid-glass-live-region-root',
  setup(def) {
    // Base owns role/aria-live/aria-atomic projection and announcement payload
    // semantics. No focus, event, command, selection, accessible-name override,
    // or material channel is added here (P-BASE-LIVE-REGION-* boundary).
    asLiveRegionRoot();
    // Restrained ordinary content treatment: bounded neutral ink and width only.
    def.rule({ when: () => true, style: tw('min-w-0 max-w-full text-foreground') });
    return (r) => r.slot();
  },
});
