import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAsyncRegionRoot } from '@proto.ui/prototypes-base/async-region/root/proto';

/** Proto extension: Shadcn has no Async Region recipe. Busy is not loading UI. */
export const asyncRegionRoot = definePrototype({
  name: 'shadcn-async-region-root',
  setup(def) {
    asAsyncRegionRoot();
    // P-SHADCN-ASYNC-REGION-VISUAL: neutral readable foreground and block layout bounds only.
    def.rule({ when: () => true, style: tw('block min-w-0 max-w-full text-foreground') });
    return (renderer) => renderer.el('div', {}, [renderer.slot()]);
  },
});

export default asyncRegionRoot;
