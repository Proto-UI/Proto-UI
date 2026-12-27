import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleRoot } from '@proto.ui/prototypes-base/collapsible';

// P-BRUTALIST-COLLAPSIBLE-BASE-INHERITANCE: Base is the only semantic owner.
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
  name: 'brutalist-collapsible-root',
  setup(def) {
    asCollapsibleRoot();
    // P-BRUTALIST-COLLAPSIBLE-VISUAL-SAFETY: reserve the same rem-space
    // as the Trigger translation, so press displacement never expands Root scroll bounds.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full font-sans font-medium text-foreground w-full grid gap-3 pr-1 pb-1'
      ),
    });
    return (r) => r.slot();
  },
});

export default collapsibleRoot;
