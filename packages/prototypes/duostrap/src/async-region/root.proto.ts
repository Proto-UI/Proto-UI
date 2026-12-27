import { definePrototype } from '@proto.ui/core/authoring';
import { asAsyncRegionRoot } from '@proto.ui/prototypes-base/async-region/root/proto';

// Semantic-only extension: Duostrap has no Async Region widget.
// Busy must not replace, hide or restyle the caller's retained content.
export const asyncRegionRoot = definePrototype({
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
  name: 'duostrap-async-region-root',
  setup() {
    asAsyncRegionRoot();
    return (renderer) => renderer.slot();
  },
});

export default asyncRegionRoot;
