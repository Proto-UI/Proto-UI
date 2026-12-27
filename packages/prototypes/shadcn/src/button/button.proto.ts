import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { NEW_YORK_BASE, NEW_YORK_VARIANTS, NEW_YORK_SIZES, NEW_YORK_WRAP_SIZES } from './new-york';
import { SHADCN_BUTTON_DISABLED_TOKENS } from './paint';
import {
  SHADCN_ACTION_BASE,
  SHADCN_ACTION_TEXT,
  SHADCN_ACTION_FOCUS,
  SHADCN_ACTION_RADIUS,
  SHADCN_ACTION_SIZES,
  SHADCN_ACTION_WRAP_SIZES,
  SHADCN_BUTTON_OUTLINE,
  SHADCN_BUTTON_OUTLINE_HOVER,
  SHADCN_MODERN_ACTION_STYLES,
  SHADCN_SECONDARY_HOVER,
  type ShadcnButtonSize,
  type ShadcnButtonVariant,
} from './profiles';

type NonOutlineVariant = 'default' | 'destructive' | 'secondary' | 'ghost' | 'link';
type TextButtonSize = 'default' | 'xs' | 'sm' | 'lg';
type IconButtonSize = 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg' | 'icon-compact';

const BUTTON_VARIANTS = [
  'default',
  'destructive',
  'outline',
  'secondary',
  'ghost',
  'link',
] as const;

const NON_OUTLINE_VARIANTS = ['default', 'destructive', 'secondary', 'ghost', 'link'] as const;

const BUTTON_SIZES = [
  'default',
  'xs',
  'sm',
  'lg',
  'icon',
  'icon-xs',
  'icon-sm',
  'icon-lg',
  'icon-compact',
] as const;

const TEXT_SIZES: readonly TextButtonSize[] = ['default', 'xs', 'sm', 'lg'];
const ICON_SIZES: readonly IconButtonSize[] = [
  'icon',
  'icon-xs',
  'icon-sm',
  'icon-lg',
  'icon-compact',
];

// Modern variants with source-identical paint; outline and Sera link have
// separate declarations below, not a renamed Rhea/Nova fallback.
const VARIANT_TOKENS: Record<NonOutlineVariant, string> = {
  default: 'bg-primary text-primary-foreground',
  destructive: 'border-transparent bg-destructive/10 text-destructive',
  secondary: 'border-transparent bg-secondary text-secondary-foreground',
  ghost: 'border-transparent bg-transparent text-foreground',
  link: 'border-transparent bg-transparent text-primary underline-offset-4',
};

const LEGACY_HOVER: Record<ShadcnButtonVariant, string> = {
  default: 'bg-primary/90',
  destructive: 'bg-destructive/90',
  outline: 'bg-accent text-accent-foreground',
  secondary: 'bg-secondary/80',
  ghost: 'bg-accent text-accent-foreground',
  link: 'underline',
};

const DARK_OUTLINE_INPUT_PROFILES = ['vega', 'nova', 'lyra'] as const;
const DARK_OUTLINE_TRANSPARENT_PROFILES = ['luma', 'rhea'] as const;

const button = definePrototype({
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
  name: 'shadcn-button',
  setup(def) {
    // Base remains the only activation/focus/disabled/press owner.
    const { disabled, hovered, focusVisible, pressed } = asButton();

    const props = def.props.define({
      variant: { type: 'enum', options: BUTTON_VARIANTS, default: 'default' },
      size: { type: 'enum', options: BUTTON_SIZES, default: 'default' },
      wrap: { type: 'boolean', default: false },
    });

    // No concrete prop default: explicit -> nearest scope -> existing Rhea.
    const style = setupShadcnStyleSelection04(def, 'rhea');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4',
      style: tw(SHADCN_ACTION_BASE),
    });
    for (let i = 0; i < NON_OUTLINE_VARIANTS.length; i++) {
      const variant = NON_OUTLINE_VARIANTS[i]!;
      def.rule({
        when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.variant) === variant,
        style: tw(VARIANT_TOKENS[variant]),
      });
    }
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
      def.rule({
        when: (read) => read.get(style) === profile,
        style: tw(SHADCN_ACTION_TEXT[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.size) !== 'icon-compact',
        style: tw(SHADCN_ACTION_RADIUS[profile]),
      });
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.variant) === 'outline',
        style: tw(SHADCN_BUTTON_OUTLINE[profile]),
      });
      for (let j = 0; j < TEXT_SIZES.length; j++) {
        const size = TEXT_SIZES[j]!;
        def.rule({
          when: (read) =>
            read.get(style) === profile && read.get(props.size) === size && !read.get(props.wrap),
          style: tw(SHADCN_ACTION_SIZES[`${profile}-${size}`]),
        });
        def.rule({
          when: (read) =>
            read.get(style) === profile && read.get(props.size) === size && read.get(props.wrap),
          style: tw(SHADCN_ACTION_WRAP_SIZES[`${profile}-${size}`]),
        });
      }
      for (let j = 0; j < ICON_SIZES.length; j++) {
        const size = ICON_SIZES[j]!;
        def.rule({
          when: (read) => read.get(style) === profile && read.get(props.size) === size,
          style: tw(SHADCN_ACTION_SIZES[`${profile}-${size}`]),
        });
      }
      def.rule({
        when: (read) =>
          read.get(style) === profile && read.get(hovered) && read.get(props.variant) === 'outline',
        style: tw(SHADCN_BUTTON_OUTLINE_HOVER[profile]),
      });
    }
    def.rule({
      when: (read) => read.get(style) === 'sera' && read.get(props.variant) === 'link',
      style: tw('underline'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(pressed) &&
        read.get(reducedMotion) !== 'reduce',
      style: tw('translate-y-px'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(hovered) &&
        read.get(props.variant) === 'default',
      style: tw('bg-primary/80'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(hovered) &&
        read.get(props.variant) === 'secondary',
      style: tw(SHADCN_SECONDARY_HOVER),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(hovered) &&
        read.get(props.variant) === 'ghost',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(hovered) &&
        read.get(props.variant) === 'link',
      style: tw('underline'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(hovered) &&
        read.get(props.variant) === 'destructive',
      style: tw('bg-destructive/20'),
    });
    // Source-specific dark outlines. Each hover branch follows its rest branch
    // so the latter cannot mask an already hovered Mira surface.
    for (let i = 0; i < DARK_OUTLINE_INPUT_PROFILES.length; i++) {
      const profile = DARK_OUTLINE_INPUT_PROFILES[i]!;
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          read.get(props.variant) === 'outline',
        style: tw('border-input bg-input/30'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          read.get(hovered) &&
          read.get(props.variant) === 'outline',
        style: tw('bg-input/50'),
      });
    }
    for (let i = 0; i < DARK_OUTLINE_TRANSPARENT_PROFILES.length; i++) {
      const profile = DARK_OUTLINE_TRANSPARENT_PROFILES[i]!;
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          read.get(props.variant) === 'outline',
        style: tw('bg-transparent'),
      });
      def.rule({
        when: (read) =>
          read.get(style) === profile &&
          read.get(colorScheme) === 'dark' &&
          read.get(hovered) &&
          read.get(props.variant) === 'outline',
        style: tw('bg-input/30'),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) === 'mira' &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline',
      style: tw('bg-input/30'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'mira' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'outline',
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'sera' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'outline',
      style: tw('bg-input/30'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'destructive',
      style: tw('bg-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'destructive',
      style: tw('bg-destructive/30'),
    });
    for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
      const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(SHADCN_ACTION_FOCUS[profile]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive',
      style: tw('border-destructive/40 ring-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive',
      style: tw('ring-destructive/40'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'ghost',
      style: tw('bg-muted/50'),
    });

    // Independently pinned 02cad611 direct legacy recipe, never modern paint.
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4',
      style: tw(NEW_YORK_BASE),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) => read.get(style) === 'new-york-v4' && read.get(props.variant) === variant,
        style: tw(NEW_YORK_VARIANTS[variant]),
      });
    }
    for (let i = 0; i < TEXT_SIZES.length; i++) {
      const size = TEXT_SIZES[i]!;
      def.rule({
        when: (read) =>
          read.get(style) === 'new-york-v4' &&
          read.get(props.size) === size &&
          !read.get(props.wrap),
        style: tw(NEW_YORK_SIZES[size]),
      });
      def.rule({
        when: (read) =>
          read.get(style) === 'new-york-v4' &&
          read.get(props.size) === size &&
          read.get(props.wrap),
        style: tw(NEW_YORK_WRAP_SIZES[size]),
      });
    }
    for (let i = 0; i < ICON_SIZES.length; i++) {
      const size = ICON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(style) === 'new-york-v4' && read.get(props.size) === size,
        style: tw(NEW_YORK_SIZES[size]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline',
      style: tw('border-input bg-input/30'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'destructive',
      style: tw('bg-destructive/60'),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) =>
          read.get(style) === 'new-york-v4' &&
          read.get(hovered) &&
          read.get(props.variant) === variant,
        style: tw(LEGACY_HOVER[variant]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'outline',
      style: tw('bg-input/50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(hovered) &&
        read.get(props.variant) === 'ghost',
      style: tw('bg-accent/50'),
    });
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(focusVisible),
      style: tw('border-ring ring-3 ring-ring/50'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive',
      style: tw('ring-destructive/20'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark' &&
        read.get(focusVisible) &&
        read.get(props.variant) === 'destructive',
      style: tw('ring-destructive/40'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(SHADCN_BUTTON_DISABLED_TOKENS),
    });

    return (r) => r.slot();
  },
});

/** Draft bounded source projection, not full upstream API/native/selector parity.
 * asChild, native forwarding, invalid/expanded/glyph selectors and extra sizes
 * retain their independent P-SHADCN-BUTTON compatibility boundary.
 */
export type { ShadcnButtonSize, ShadcnButtonVariant };
export default button;
