import { definePrototype } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';

const popoverRoot = definePrototype({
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
  name: 'duostrap-popover-root',
  setup() {
    // Semantic provider only; anchored surface paint belongs to Content.
    asPopoverRoot();
    return (r) => r.slot();
  },
});

export default popoverRoot;
