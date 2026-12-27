import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asAsyncRegionRoot } from '@proto.ui/prototypes-base/async-region/root/proto';

// Semantic-only Proto extension; there is no upstream Neo async-region component
// to pin. Base owns the governed busy fact, its aria-busy projection, and the
// preservation of authored descendants, so this layer adds only the restrained
// family ink, DM Sans body font role, and block bounded width chrome
// (P-BRUTALIST-ASYNC-REGION-VISUAL-GRAMMAR). Busy is not a loading widget: no
// spinner, skeleton, progress, toast, timer, or second state machine is added.
const ROOT_SURFACE_TOKENS = 'block min-w-0 max-w-full font-sans text-foreground';

const asyncRegionRoot = definePrototype({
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
  name: 'brutalist-async-region-root',
  setup(def) {
    // P-BRUTALIST-ASYNC-REGION-BASE-INHERITANCE: one inherited semantic owner;
    // no focus, event, command, announcement channel, accessible-name override,
    // or second busy state machine is added here.
    asAsyncRegionRoot();
    def.rule({ when: () => true, style: tw(ROOT_SURFACE_TOKENS) });
    return (renderer) => renderer.slot();
  },
});

export default asyncRegionRoot;
