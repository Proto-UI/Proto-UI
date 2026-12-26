import { tw, type Definition } from '@proto.ui/core/authoring';
import type { AlertDialogCommand } from '@proto.ui/prototypes-base/alert-dialog/authoring';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import {
  SHADCN_MODERN_ACTION_STYLES,
  SHADCN_ACTION_BASE,
  SHADCN_ACTION_TEXT,
  SHADCN_ACTION_RADIUS,
  SHADCN_ACTION_FOCUS,
  SHADCN_ACTION_SIZES,
  SHADCN_ACTION_WRAP_SIZES,
  SHADCN_BUTTON_OUTLINE,
  SHADCN_BUTTON_OUTLINE_HOVER,
  SHADCN_SECONDARY_HOVER,
} from '../button/profiles';
import {
  SHADCN_BUTTON_BASE_TOKENS,
  SHADCN_BUTTON_DEFAULT_SIZE_TOKENS,
  SHADCN_BUTTON_WRAP_DEFAULT_SIZE_TOKENS,
  SHADCN_BUTTON_DEFAULT_VARIANT_TOKENS,
  SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS,
  SHADCN_BUTTON_OUTLINE_HOVER_TOKENS,
  SHADCN_BUTTON_FOCUS_TOKENS,
  SHADCN_BUTTON_DISABLED_TOKENS,
} from '../button/paint';
export type ShadcnAlertDialogActionVariant =
  | 'default'
  | 'destructive'
  | 'outline'
  | 'secondary'
  | 'ghost'
  | 'link';
export type ShadcnAlertDialogActionSize = 'default' | 'sm' | 'lg' | 'icon';

const MODERN_VARIANTS: Record<Exclude<ShadcnAlertDialogActionVariant, 'outline'>, string> = {
  default: 'bg-primary text-primary-foreground',
  destructive: 'border-transparent bg-destructive/10 text-destructive',
  secondary: 'border-transparent bg-secondary text-secondary-foreground',
  ghost: 'border-transparent bg-transparent text-foreground',
  link: 'border-transparent bg-transparent text-primary underline-offset-4',
};

const MODERN_HOVER: Record<Exclude<ShadcnAlertDialogActionVariant, 'outline'>, string> = {
  default: 'bg-primary/80',
  destructive: 'bg-destructive/20',
  secondary: SHADCN_SECONDARY_HOVER,
  ghost: 'bg-muted text-foreground',
  link: 'underline',
};

const NEW_YORK_VARIANTS: Record<ShadcnAlertDialogActionVariant, string> = {
  default: SHADCN_BUTTON_DEFAULT_VARIANT_TOKENS,
  destructive: 'bg-destructive text-white shadow-xs',
  outline: SHADCN_BUTTON_OUTLINE_VARIANT_TOKENS,
  secondary: 'bg-secondary text-secondary-foreground shadow-xs',
  ghost: 'bg-transparent text-foreground',
  link: 'bg-transparent text-primary underline-offset-4',
};

const NEW_YORK_HOVER: Record<ShadcnAlertDialogActionVariant, string> = {
  default: 'bg-primary/90',
  destructive: 'bg-destructive/90',
  outline: SHADCN_BUTTON_OUTLINE_HOVER_TOKENS,
  secondary: 'bg-secondary/80',
  ghost: 'bg-accent text-accent-foreground',
  link: 'underline',
};

const NEW_YORK_SIZES: Record<ShadcnAlertDialogActionSize, string> = {
  default: SHADCN_BUTTON_DEFAULT_SIZE_TOKENS,
  sm: 'h-8 rounded-md gap-1.5 px-3 whitespace-nowrap',
  lg: 'h-10 rounded-md px-6 whitespace-nowrap',
  icon: 'size-9 whitespace-nowrap',
};

const NEW_YORK_WRAP_SIZES: Record<Exclude<ShadcnAlertDialogActionSize, 'icon'>, string> = {
  default: SHADCN_BUTTON_WRAP_DEFAULT_SIZE_TOKENS,
  sm: 'min-h-8 h-auto gap-1.5 px-3 py-1 whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
  lg: 'min-h-10 h-auto gap-2 px-6 py-1 whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
};

/** Finite passive Button paint for AlertDialog Trigger, Action, and Cancel.
 * AlertDialog commands retain their single Base interaction owner.
 */
export function setupAlertDialogButtonPaint(
  def: Definition,
  state: AlertDialogCommand,
  defaultVariant: ShadcnAlertDialogActionVariant
) {
  const variants = ['default', 'destructive', 'outline', 'secondary', 'ghost', 'link'] as const;
  const modern = ['default', 'destructive', 'secondary', 'ghost', 'link'] as const;
  const sizes = ['default', 'sm', 'lg', 'icon'] as const;
  const props = def.props.define({
    variant: { type: 'enum', empty: 'fallback', options: variants, default: defaultVariant },
    size: { type: 'enum', empty: 'fallback', options: sizes, default: 'default' },
    wrap: { type: 'boolean', empty: 'fallback', default: false },
  });
  const style = setupShadcnStyleSelection04(def, 'new-york-v4');
  const colorScheme = def.meta.preference('preference.colorScheme');

  // New York compatibility recipe.
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4',
    style: tw(SHADCN_BUTTON_BASE_TOKENS),
  });
  for (let i = 0; i < variants.length; i++) {
    const variant = variants[i]!;
    def.rule({
      when: (read) => read.get(style) === 'new-york-v4' && read.get(props.variant) === variant,
      style: tw(NEW_YORK_VARIANTS[variant]),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/60'),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'outline',
    style: tw('border-input bg-input/30'),
  });
  for (let i = 0; i < variants.length; i++) {
    const variant = variants[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === 'new-york-v4' &&
        read.get(props.variant) === variant &&
        read.get(state.hovered) &&
        !read.get(state.disabled),
      style: tw(NEW_YORK_HOVER[variant]),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'outline' &&
      read.get(state.hovered) &&
      !read.get(state.disabled),
    style: tw('bg-input/50'),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      read.get(props.variant) === 'ghost',
    style: tw('bg-accent/50'),
  });
  for (let i = 0; i < sizes.length; i++) {
    const size = sizes[i]!;
    if (size === 'icon') {
      def.rule({
        when: (read) => read.get(style) === 'new-york-v4' && read.get(props.size) === size,
        style: tw(NEW_YORK_SIZES[size]),
      });
    } else {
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
  }
  def.rule({
    when: (read) => read.get(style) === 'new-york-v4' && read.get(state.focusVisible),
    style: tw(SHADCN_BUTTON_FOCUS_TOKENS),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(state.focusVisible) &&
      read.get(props.variant) === 'destructive',
    style: tw('ring-destructive/20'),
  });
  def.rule({
    when: (read) =>
      read.get(style) === 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.focusVisible) &&
      read.get(props.variant) === 'destructive',
    style: tw('ring-destructive/40'),
  });

  // Eight modern style profiles (vega, nova, maia, lyra, mira, luma, sera, rhea).
  for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
    const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
    def.rule({
      when: (read) => read.get(style) === profile,
      style: tw(SHADCN_ACTION_BASE, SHADCN_ACTION_TEXT[profile], SHADCN_ACTION_RADIUS[profile]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(props.variant) === 'outline',
      style: tw(SHADCN_BUTTON_OUTLINE[profile]),
    });
    for (let i = 0; i < sizes.length; i++) {
      const size = sizes[i]!;
      if (size === 'icon') {
        def.rule({
          when: (read) => read.get(style) === profile && read.get(props.size) === size,
          style: tw(SHADCN_ACTION_SIZES[`${profile}-${size}`]),
        });
      } else {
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
    }
  }

  for (let i = 0; i < modern.length; i++) {
    const variant = modern[i]!;
    def.rule({
      when: (read) => read.get(style) !== 'new-york-v4' && read.get(props.variant) === variant,
      style: tw(MODERN_VARIANTS[variant]),
    });
  }
  def.rule({
    when: (read) => read.get(style) === 'sera' && read.get(props.variant) === 'link',
    style: tw('underline'),
  });
  def.rule({
    when: (read) =>
      read.get(style) !== 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/20'),
  });

  // Dark outline rules matching Button and passive overlay actions.
  const darkBorder = ['vega', 'nova', 'lyra'] as const;
  for (let i = 0; i < darkBorder.length; i++) {
    const profile = darkBorder[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline',
      style: tw('border-input bg-input/30'),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) === 'mira' &&
      read.get(colorScheme) === 'dark' &&
      read.get(props.variant) === 'outline',
    style: tw('bg-input/30'),
  });
  const darkTransparent = ['luma', 'rhea'] as const;
  for (let i = 0; i < darkTransparent.length; i++) {
    const profile = darkTransparent[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline',
      style: tw('bg-transparent'),
    });
  }

  for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
    const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(props.variant) === 'outline' &&
        read.get(state.hovered) &&
        !read.get(state.disabled),
      style: tw(SHADCN_BUTTON_OUTLINE_HOVER[profile]),
    });
  }
  for (let i = 0; i < modern.length; i++) {
    const variant = modern[i]!;
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(props.variant) === variant &&
        read.get(state.hovered) &&
        !read.get(state.disabled),
      style: tw(MODERN_HOVER[variant]),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) !== 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      read.get(props.variant) === 'destructive',
    style: tw('bg-destructive/30'),
  });
  def.rule({
    when: (read) =>
      read.get(style) !== 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.hovered) &&
      !read.get(state.disabled) &&
      read.get(props.variant) === 'ghost',
    style: tw('bg-muted/50'),
  });
  const darkOutlineHover = ['vega', 'nova', 'lyra', 'maia', 'mira'] as const;
  for (let i = 0; i < darkOutlineHover.length; i++) {
    const profile = darkOutlineHover[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline' &&
        read.get(state.hovered) &&
        !read.get(state.disabled),
      style: tw('bg-input/50'),
    });
  }
  const darkSubtleHover = ['luma', 'sera', 'rhea'] as const;
  for (let i = 0; i < darkSubtleHover.length; i++) {
    const profile = darkSubtleHover[i]!;
    def.rule({
      when: (read) =>
        read.get(style) === profile &&
        read.get(colorScheme) === 'dark' &&
        read.get(props.variant) === 'outline' &&
        read.get(state.hovered) &&
        !read.get(state.disabled),
      style: tw('bg-input/30'),
    });
  }

  for (let i = 0; i < SHADCN_MODERN_ACTION_STYLES.length; i++) {
    const profile = SHADCN_MODERN_ACTION_STYLES[i]!;
    def.rule({
      when: (read) => read.get(style) === profile && read.get(state.focusVisible),
      style: tw(SHADCN_ACTION_FOCUS[profile]),
    });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(state.pressed) && !read.get(state.disabled),
      style: tw('translate-y-px'),
    });
  }
  def.rule({
    when: (read) =>
      read.get(style) !== 'new-york-v4' &&
      read.get(state.focusVisible) &&
      read.get(props.variant) === 'destructive',
    style: tw('border-destructive/40 ring-destructive/20'),
  });
  def.rule({
    when: (read) =>
      read.get(style) !== 'new-york-v4' &&
      read.get(colorScheme) === 'dark' &&
      read.get(state.focusVisible) &&
      read.get(props.variant) === 'destructive',
    style: tw('ring-destructive/40'),
  });

  def.rule({
    when: (read) => read.get(state.disabled),
    style: tw(SHADCN_BUTTON_DISABLED_TOKENS),
  });

  return style;
}
