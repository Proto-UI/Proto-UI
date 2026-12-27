import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asHoverCardRoot } from '@proto.ui/prototypes-base/hover-card/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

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
  name: 'shadcn-hover-card-root',
  setup(def) {
    // P-SHADCN-HOVER-CARD-BASE-INHERITANCE,
    // P-SHADCN-HOVER-CARD-CURRENT-BASE-DEVIATIONS
    asHoverCardRoot();
    setupShadcnStyleScope04(def);
    // P-SHADCN-HOVER-CARD-CURRENT-VISUAL-SURFACE
    def.rule({ when: () => true, style: tw('relative inline-flex items-start') });
    return (r) => r.slot();
  },
});

/** P-SHADCN-HOVER-CARD-DIRECT-ENTRY; parity is bounded by P-SHADCN-HOVER-CARD-COMPATIBILITY-SUBSET. */

export default hoverCardRoot;
