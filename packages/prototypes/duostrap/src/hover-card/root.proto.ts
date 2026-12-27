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
  name: 'duostrap-hover-card-root',
  setup(def) {
    asHoverCardRoot();
    def.rule({ when: () => true, style: tw('relative inline-flex min-w-0') });
    return (r) => r.slot();
  },
});

export default hoverCardRoot;
