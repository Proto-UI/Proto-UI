import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCollapsibleTrigger } from '@proto.ui/prototypes-base/collapsible';
import { BRUTALIST_ACTION_MOTION_TOKENS, BRUTALIST_PRESS_TOKENS } from '../style';

const VARIANT_OPTIONS = ['default', 'neutral', 'noShadow'] as const;

// P-BRUTALIST-COLLAPSIBLE-TRIGGER-BASE-INHERITANCE: Base is the only semantic owner.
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
  name: 'brutalist-collapsible-trigger',
  setup(def) {
    const { pressed, focusVisible, disabled } = asCollapsibleTrigger();
    const props = def.props.define({
      variant: {
        type: 'enum',
        options: VARIANT_OPTIONS,
        empty: 'fallback',
        default: 'default',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const colorScheme = def.meta.preference('preference.colorScheme');

    // P-BRUTALIST-COLLAPSIBLE-TRIGGER-VISUAL-SAFETY: no fixed width/height or clipped long label.
    // Raised control: 4px hard shadow at rest; +4px,+4px press-only displacement (no hover shift).
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-main-foreground wrap-anywhere whitespace-break-spaces text-left cursor-pointer select-none inline-flex items-center justify-start gap-2 rounded-base border-2 border-border bg-main px-4 py-2 text-sm font-sans font-medium relative hit-envelope-translate-1'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => !(read.get(reducedMotion) === 'no-preference'),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(colorScheme) === 'dark',
      style: tw('border-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(colorScheme) !== 'dark' &&
        read.get(props.variant) !== 'noShadow' &&
        !read.get(pressed),
      style: tw('shadow-[4px_4px_0_0_#000]'),
    });
    def.rule({
      when: (read) =>
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) !== 'noShadow' &&
        !read.get(pressed),
      style: tw('shadow-[4px_4px_0_0_var(--pui-foreground)]'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'neutral',
      style: tw('bg-secondary-background text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'noShadow',
      style: tw('bg-secondary-background text-foreground shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(pressed) &&
        (read.get(props.variant) === 'default' || read.get(props.variant) === 'neutral'),
      style: tw(BRUTALIST_PRESS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none forced-colors-focus-outline ring-2 ring-ring ring-offset-2 ring-offset-background'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50 pointer-events-none cursor-default'),
    });
    return (r) => r.slot();
  },
});

export default collapsibleTrigger;
