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
  name: 'brutalist-hover-card-root',
  setup(def) {
    // P-BRUTALIST-HOVER-CARD-BASE-INHERITANCE
    asHoverCardRoot();
    // P-BRUTALIST-HOVER-CARD-VISUAL-GRAMMAR
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.slot();
  },
});

/** P-BRUTALIST-HOVER-CARD-ENTRY */
export default hoverCardRoot;
