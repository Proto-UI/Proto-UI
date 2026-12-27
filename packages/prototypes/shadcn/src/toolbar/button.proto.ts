import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarButton } from '@proto.ui/prototypes-base/toolbar';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { SHADCN_STYLE_IDS, type ShadcnStyleId } from '../style-scope/ids';

const BUTTON_VARIANTS = ['ghost', 'outline', 'secondary', 'default', 'destructive'] as const;
const BUTTON_SIZE_OPTIONS = ['default', 'sm', 'lg', 'icon'] as const;
type ToolbarButtonSize = (typeof BUTTON_SIZE_OPTIONS)[number];

const BUTTON_PROFILE = {
  vega: 'rounded-md border border-transparent bg-clip-padding text-sm font-medium',
  nova: 'rounded-lg border border-transparent bg-clip-padding text-sm font-medium',
  maia: 'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  lyra: 'rounded-none border border-transparent bg-clip-padding text-xs font-medium',
  mira: 'rounded-md border border-transparent bg-clip-padding text-xs leading-relaxed font-medium',
  luma: 'rounded-[var(--pui-radius-4xl)] border border-transparent bg-clip-padding text-sm font-medium',
  sera: 'rounded-none border border-transparent bg-clip-padding text-xs font-semibold uppercase tracking-widest',
  rhea: 'rounded-[var(--pui-radius-2xl)] border border-transparent bg-clip-padding text-sm font-medium',
  'new-york-v4': 'rounded-md border border-transparent text-sm font-medium',
} as const satisfies Record<ShadcnStyleId, string>;

const BUTTON_SIZES: Record<ShadcnStyleId, Record<ToolbarButtonSize, string>> = {
  vega: {
    default: 'h-9 gap-1.5 px-2.5',
    sm: 'h-8 gap-1 px-2.5',
    lg: 'h-10 gap-1.5 px-3',
    icon: 'size-9 p-0',
  },
  nova: {
    default: 'h-8 gap-1.5 px-2.5',
    sm: 'h-7 gap-1 px-2.5 text-[0.8rem]',
    lg: 'h-9 gap-1.5 px-3',
    icon: 'size-8 p-0',
  },
  maia: {
    default: 'h-9 gap-1.5 px-3',
    sm: 'h-8 gap-1 px-3',
    lg: 'h-10 gap-1.5 px-4',
    icon: 'size-9 p-0',
  },
  lyra: {
    default: 'h-8 gap-1.5 px-2.5',
    sm: 'h-7 gap-1 px-2.5',
    lg: 'h-9 gap-1.5 px-3',
    icon: 'size-8 p-0',
  },
  mira: {
    default: 'h-7 gap-1 px-2',
    sm: 'h-6 gap-1 px-2',
    lg: 'h-8 gap-1 px-2.5',
    icon: 'size-7 p-0',
  },
  luma: {
    default: 'h-9 gap-1.5 px-3',
    sm: 'h-8 gap-1 px-3',
    lg: 'h-10 gap-1.5 px-4',
    icon: 'size-9 p-0',
  },
  sera: {
    default: 'h-10 gap-1.5 px-6',
    sm: 'h-9 gap-1 px-4',
    lg: 'h-11 gap-1.5 px-8',
    icon: 'size-10 p-0',
  },
  rhea: {
    default: 'h-8 gap-1.5 px-3',
    sm: 'h-7 gap-1 px-3',
    lg: 'h-9 gap-1.5 px-4',
    icon: 'size-8 p-0',
  },
  'new-york-v4': {
    default: 'h-9 gap-2 px-4 py-2',
    sm: 'h-8 gap-1.5 px-3',
    lg: 'h-10 gap-2 px-6',
    icon: 'size-9 p-0',
  },
};

const BUTTON_FOCUS = {
  vega: 'border-ring ring-3 ring-ring/50',
  nova: 'border-ring ring-3 ring-ring/50',
  maia: 'border-ring ring-3 ring-ring/50',
  lyra: 'border-ring ring-1 ring-ring/50',
  mira: 'border-ring ring-2 ring-ring/30',
  luma: 'border-ring ring-3 ring-ring/30',
  sera: 'border-ring ring-2 ring-ring/30',
  rhea: 'border-ring ring-3 ring-ring/30',
  'new-york-v4': 'border-ring ring-3 ring-ring/50',
} as const satisfies Record<ShadcnStyleId, string>;

const OUTLINE_REST = {
  vega: 'border-border bg-background text-foreground shadow-xs',
  nova: 'border-border bg-background text-foreground',
  maia: 'border-border bg-input/30 text-foreground',
  lyra: 'border-border bg-background text-foreground',
  mira: 'border-border bg-transparent text-foreground',
  luma: 'border-border bg-background text-foreground',
  sera: 'border-border bg-transparent text-foreground',
  rhea: 'border-border bg-background text-foreground',
  'new-york-v4': 'border-border bg-background text-foreground shadow-xs',
} as const satisfies Record<ShadcnStyleId, string>;

const toolbarButton = definePrototype({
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
  name: 'shadcn-toolbar-button',
  setup(def) {
    const props = def.props.define({
      variant: { type: 'enum', options: BUTTON_VARIANTS, default: 'ghost', empty: 'fallback' },
      size: { type: 'enum', options: BUTTON_SIZE_OPTIONS, default: 'default', empty: 'fallback' },
    });

    const { disabled, focusVisible } = asToolbarButton();
    const style = setupShadcnStyleSelection04(def, 'rhea');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    const hovered = def.state.define<boolean>('collectionPointerPaint', {
      initialize: () => false,
    });
    const pressed = def.state.define<boolean>('toolbarPointerPressed', {
      initialize: () => false,
    });

    const clearPointer = def.action('clearPointer', (run) => {
      run.set(hovered, false);
      run.set(pressed, false);
    });
    const clearOnDisabled = def.action('clearOnDisabled', (run) => {
      if (run.get(disabled)) {
        run.set(hovered, false);
        run.set(pressed, false);
      }
    });

    def.event.on(
      'pointer.enter',
      def.action('onPointerEnter', (run) => {
        if (!run.get(disabled)) run.set(hovered, true);
      })
    );
    def.event.on('pointer.leave', clearPointer);
    def.event.on('pointer.cancel', clearPointer);
    def.event.on(
      'pointer.down',
      def.action('onPointerDown', (run) => {
        if (!run.get(disabled)) run.set(pressed, true);
      })
    );
    def.event.on(
      'pointer.up',
      def.action('onPointerUp', (run) => {
        run.set(pressed, false);
      })
    );
    def.lifecycle.onUnmounted(clearPointer);
    def.observe(disabled, clearOnDisabled);

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    for (let i = 0; i < SHADCN_STYLE_IDS.length; i++) {
      const profile = SHADCN_STYLE_IDS[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(BUTTON_PROFILE[profile]),
      });
      for (let j = 0; j < BUTTON_SIZE_OPTIONS.length; j++) {
        const size = BUTTON_SIZE_OPTIONS[j]!;
        def.rule({
          when: (read) => read.get(style) === profile && read.get(props.size) === size,
          style: tw(BUTTON_SIZES[profile][size]),
        });
      }

      // Variant: ghost (default)
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'ghost',
        style: tw('bg-transparent text-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'ghost' &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw(
          profile === 'new-york-v4'
            ? 'bg-accent text-accent-foreground'
            : 'bg-muted text-foreground'
        ),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'ghost' &&
          read.get(hovered) &&
          !read.get(disabled) &&
          read.get(colorScheme) === 'dark',
        style: tw(profile === 'new-york-v4' ? 'bg-accent/50' : 'bg-muted/50'),
      });

      // Variant: outline
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'outline',
        style: tw(OUTLINE_REST[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'outline' &&
          read.get(colorScheme) === 'dark',
        style: tw(
          profile === 'maia' || profile === 'mira'
            ? 'bg-input/30'
            : profile === 'luma' || profile === 'rhea' || profile === 'sera'
              ? 'bg-transparent'
              : 'bg-input/30 border-input'
        ),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'outline' &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw(
          profile === 'new-york-v4'
            ? 'bg-accent text-accent-foreground'
            : profile === 'maia' || profile === 'mira'
              ? 'bg-input/50 text-foreground'
              : 'bg-muted text-foreground'
        ),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'outline' &&
          read.get(hovered) &&
          !read.get(disabled) &&
          read.get(colorScheme) === 'dark',
        style: tw(
          profile === 'luma' || profile === 'rhea' || profile === 'sera'
            ? 'bg-input/30'
            : 'bg-input/50'
        ),
      });

      // Variant: default (primary)
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'default',
        style: tw('bg-primary text-primary-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'default' &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw(profile === 'new-york-v4' ? 'bg-primary/90' : 'bg-primary/80'),
      });

      // Variant: secondary
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'secondary',
        style: tw('bg-secondary text-secondary-foreground'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'secondary' &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw('bg-secondary/80'),
      });

      // Variant: destructive
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'destructive',
        style: tw(
          profile === 'new-york-v4'
            ? 'bg-destructive text-white'
            : 'bg-destructive/10 text-destructive'
        ),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'destructive' &&
          read.get(colorScheme) === 'dark',
        style: tw(profile === 'new-york-v4' ? 'bg-destructive/60' : 'bg-destructive/20'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'destructive' &&
          read.get(hovered) &&
          !read.get(disabled),
        style: tw(profile === 'new-york-v4' ? 'bg-destructive/90' : 'bg-destructive/20'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(props.variant) === 'destructive' &&
          read.get(hovered) &&
          !read.get(disabled) &&
          read.get(colorScheme) === 'dark',
        style: tw(profile === 'new-york-v4' ? 'bg-destructive/90' : 'bg-destructive/30'),
      });

      // Press feedback (modern styles, guarded by reducedMotion)
      if (profile !== 'new-york-v4') {
        def.rule({
          when: (read) =>
            read.get(style) === profile &&
            read.get(pressed) &&
            !read.get(disabled) &&
            read.get(reducedMotion) !== 'reduce',
          style: tw('translate-y-px'),
        });
      }

      // Focus ring per profile
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(focusVisible) &&
          read.get(props.variant) !== 'destructive',
        style: tw(BUTTON_FOCUS[profile]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(focusVisible) &&
          read.get(props.variant) === 'destructive',
        style: tw(
          profile === 'lyra'
            ? 'ring-1'
            : profile === 'mira' || profile === 'sera'
              ? 'ring-2'
              : 'ring-3'
        ),
      });
    }

    def.rule({
      when: (read) =>
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive' &&
        read.get(colorScheme) !== 'dark',
      style: tw('border-destructive/40 ring-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive' &&
        read.get(colorScheme) === 'dark',
      style: tw('border-destructive/40 ring-destructive/40'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });
    return (r) => r.slot();
  },
});

export default toolbarButton;
