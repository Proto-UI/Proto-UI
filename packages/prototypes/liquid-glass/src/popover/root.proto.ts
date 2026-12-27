import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';

const popoverRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-popover-root',
  setup(def) {
    asPopoverRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.slot();
  },
});

export default popoverRoot;
