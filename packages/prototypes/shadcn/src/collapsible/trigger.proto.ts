import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const PROFILE_RECIPES = [
  ['rhea', 'rounded-xl shadow-xs'],
  ['luma', 'rounded-xl shadow-xs'],
  ['maia', 'rounded-xl shadow-xs'],
  ['lyra', 'rounded-none shadow-none'],
  ['vega', 'rounded-lg shadow-xs'],
  ['nova', 'rounded-lg shadow-xs'],
  ['mira', 'rounded-lg shadow-xs'],
  ['sera', 'rounded-lg shadow-xs'],
] as const;

const VARIANT_OPTIONS = ['default', 'ghost', 'outline', 'plain'] as const;
const SIZE_OPTIONS = ['default', 'sm', 'icon'] as const;

// P-SHADCN-COLLAPSIBLE-TRIGGER-BASE-INHERITANCE: Base is the only semantic owner.
// The pinned reference primitives are unstyled; these safe host defaults are a Proto UI delta.
const collapsibleTrigger = definePrototype({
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
  name: 'shadcn-collapsible-trigger',
  setup(def) {
    const { expanded, hovered, pressed, focusVisible, disabled } = asCollapsibleTrigger();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: VARIANT_OPTIONS,
        empty: 'fallback',
        default: 'default',
      },
      size: {
        type: 'enum',
        options: SIZE_OPTIONS,
        empty: 'fallback',
        default: 'default',
      },
    });

    // P-SHADCN-COLLAPSIBLE-TRIGGER-VISUAL-SAFETY: no fixed width/height or clipped long label.
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-foreground wrap-anywhere whitespace-break-spaces text-left cursor-pointer select-none inline-flex items-center justify-start gap-2 rounded-md border border-border bg-background text-sm font-medium shadow-sm transition-colors'
      ),
    });

    for (let i = 0; i < PROFILE_RECIPES.length; i++) {
      const profile = PROFILE_RECIPES[i]![0];
      const tokens = PROFILE_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(tokens),
      });
    }

    def.rule({
      when: (read) => read.get(props.variant) === 'ghost',
      style: tw('border-transparent bg-transparent shadow-none'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'outline',
      style: tw('border-border bg-background shadow-xs'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'plain',
      style: tw('border-0 border-transparent bg-transparent p-0 rounded-none shadow-none'),
    });

    def.rule({
      when: (read) => read.get(props.size) === 'default' && read.get(props.variant) !== 'plain',
      style: tw('px-3 py-2'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'sm' && read.get(props.variant) !== 'plain',
      style: tw('px-2.5 py-1.5 text-sm'),
    });
    def.rule({
      when: (read) => read.get(props.size) === 'icon',
      style: tw('size-8 p-0 justify-center'),
    });

    def.rule({
      when: (read) =>
        read.get(expanded) &&
        !read.get(pressed) &&
        (read.get(props.variant) === 'default' || read.get(props.variant) === 'outline'),
      style: tw('bg-muted/50 text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(expanded) && !read.get(pressed) && read.get(props.variant) === 'ghost',
      style: tw('bg-muted text-foreground'),
    });

    def.rule({
      when: (read) => read.get(hovered),
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(pressed),
      style: tw('bg-muted shadow-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none forced-colors-focus-outline border-ring ring-[3px] ring-ring/50'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 pointer-events-none cursor-default'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleTrigger;
