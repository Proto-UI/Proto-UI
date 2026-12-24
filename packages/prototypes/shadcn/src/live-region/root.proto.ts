import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asLiveRegionRoot } from '@proto.ui/prototypes-base/live-region/proto';

const ROOT_SURFACE_TOKENS = 'min-w-0 max-w-full text-foreground';

/** Proto extension, not an upstream Shadcn component or a notification owner. */
export const liveRegionRoot = definePrototype({
  name: 'shadcn-live-region-root',
  setup(def) {
    asLiveRegionRoot();
    def.rule({ when: () => true, style: tw(ROOT_SURFACE_TOKENS) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default liveRegionRoot;
