import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

// P-SHADCN-COLLAPSIBLE-BASE-INHERITANCE: Base is the only semantic owner.
// The pinned reference primitives are unstyled; these safe host defaults are a Proto UI delta.
const collapsibleRoot = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-collapsible-root',
  setup(def) {
    asCollapsibleRoot();
    setupShadcnStyleScope04(def);
    // Both the adopted f31ed819 New York primitives and all eight modern
    // 3d98900e primitives are unstyled. This existing frame remains a declared
    // Proto delta for every selection, not an invented upstream profile.
    // P-SHADCN-COLLAPSIBLE-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full text-foreground w-full grid gap-2'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleRoot;
