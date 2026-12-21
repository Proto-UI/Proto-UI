// Neutral content-region projection: family ink only, no optical material owner.
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAsyncRegionRoot,
  type AsyncRegionRootProps,
  type AsyncRegionRootExposes,
} from '@proto.ui/prototypes-base/async-region';

export default definePrototype({
  name: 'liquid-glass-async-region-root',
  setup(def) {
    // Base owns the governed busy projection, the single exposes state handle,
    // and authored-content/focus preservation. No announcement, focus, input,
    // or material channel is added here (P-BASE-ASYNC-REGION-* boundary).
    asAsyncRegionRoot();
    // Restrained ordinary content treatment: block layout bounds and neutral ink only, no glass material.
    def.rule({ when: () => true, style: tw('block min-w-0 max-w-full text-foreground') });
    return (renderer) => renderer.slot();
  },
});
