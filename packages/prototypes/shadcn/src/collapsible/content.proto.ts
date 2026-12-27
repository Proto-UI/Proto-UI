import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleContent } from '@proto.ui/prototypes-base/collapsible';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

// Keep the finite profile inventory visible to static package CSS collection.
const PROFILE_CONTENT_RECIPES = [
  [
    'rhea',
    'rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10 border-transparent p-3.5',
  ],
  [
    'luma',
    'rounded-xl bg-card text-card-foreground shadow-xs ring-1 ring-foreground/10 border-transparent p-3.5',
  ],
  ['maia', 'rounded-2xl bg-card text-card-foreground shadow-xs p-3.5'],
  ['lyra', 'rounded-none'],
  ['vega', 'rounded-lg'],
  ['nova', 'rounded-lg'],
  ['mira', 'rounded-lg'],
  ['sera', 'rounded-lg'],
] as const;

const VARIANT_OPTIONS = ['default', 'plain'] as const;

// P-SHADCN-COLLAPSIBLE-CONTENT-BASE-INHERITANCE: Base is the only semantic owner.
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
  name: 'shadcn-collapsible-content',
  setup(def) {
    asCollapsibleContent();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: VARIANT_OPTIONS,
        empty: 'fallback',
        default: 'default',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // P-SHADCN-COLLAPSIBLE-CONTENT-VISUAL-SAFETY: no fixed width/height or clipped long label.
    // duration-150 also sets transition-duration. Keep the entry fade without
    // interpolating layout when the profile or the reader's font size changes.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-foreground wrap-anywhere rounded-md border border-border bg-background p-3 text-sm transition-none'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'reduce',
      style: tw('animate-in fade-in-0 duration-150'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none'),
    });
    for (let i = 0; i < PROFILE_CONTENT_RECIPES.length; i++) {
      const profile = PROFILE_CONTENT_RECIPES[i]![0];
      const tokens = PROFILE_CONTENT_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'default',
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(props.variant) === 'plain',
      style: tw('border-0 border-transparent bg-transparent p-0 rounded-none shadow-none ring-0'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleContent;
