import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';

// P-BRUTALIST-COLLAPSIBLE-CONTENT-BASE-INHERITANCE: Base is the only semantic owner.
// The pinned reference primitives are unstyled; these safe host defaults are a Proto UI delta.
const collapsibleContent = definePrototype({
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
  name: 'brutalist-collapsible-content',
  setup(def) {
    asCollapsibleContent();
    const colorScheme = def.meta.preference('preference.colorScheme');
    // P-BRUTALIST-COLLAPSIBLE-CONTENT-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full font-sans font-medium text-foreground wrap-anywhere rounded-base border-2 border-border bg-secondary-background p-4 text-sm'
      ),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark',
      style: tw('border-foreground'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleContent;
