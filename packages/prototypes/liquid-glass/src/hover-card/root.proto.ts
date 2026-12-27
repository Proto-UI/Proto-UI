import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardRoot } from '@proto.ui/prototypes-base/hover-card/root/proto';

const hoverCardRoot = definePrototype({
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
  name: 'liquid-glass-hover-card-root',
  setup(def) {
    const behavior = asHoverCardRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex items-start min-w-0') });
    return (r) => r.slot();
  },
});

export default hoverCardRoot;
