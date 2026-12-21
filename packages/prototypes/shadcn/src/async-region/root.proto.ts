import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asAsyncRegionRoot,
  type AsyncRegionRootExposes,
  type AsyncRegionRootProps,
} from '@proto.ui/prototypes-base/async-region';

/** Proto extension: Shadcn has no Async Region recipe. Busy is not loading UI. */
export const asyncRegionRoot = definePrototype({
  name: 'shadcn-async-region-root',
  setup(def) {
    asAsyncRegionRoot();
    // P-SHADCN-ASYNC-REGION-VISUAL: neutral readable foreground and block layout bounds only.
    def.rule({ when: () => true, style: tw('block min-w-0 max-w-full text-foreground') });
    return (renderer) => renderer.slot();
  },
});

export default asyncRegionRoot;
