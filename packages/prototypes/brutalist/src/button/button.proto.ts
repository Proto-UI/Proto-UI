import { definePrototype, tw, type Definition } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_HOVER_LIFT_TOKENS,
  BRUTALIST_MOTION_HIT_TOKENS,
  BRUTALIST_PRESS_TOKENS,
  BRUTALIST_STRUCTURE_TOKENS,
  BRUTALIST_ACTION_MOTION_TOKENS,
} from '../style';

export type BrutalistButtonVariant = 'solid' | 'surface' | 'destructive' | 'noShadow';
export type BrutalistButtonColor = 'main' | 'mint' | 'lavender' | 'coral' | 'sky';
export type BrutalistButtonSize =
  | 'default'
  | 'xs'
  | 'sm'
  | 'lg'
  | 'icon'
  | 'icon-xs'
  | 'icon-sm'
  | 'icon-lg';

type TextButtonSize = 'default' | 'xs' | 'sm' | 'lg';
type IconButtonSize = 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg';

const BUTTON_VARIANTS = ['solid', 'surface', 'destructive', 'noShadow'] as const;
const BUTTON_COLORS = ['main', 'mint', 'lavender', 'coral', 'sky'] as const;
const BUTTON_SIZES = [
  'default',
  'xs',
  'sm',
  'lg',
  'icon',
  'icon-xs',
  'icon-sm',
  'icon-lg',
] as const;
const TEXT_SIZES: readonly TextButtonSize[] = ['default', 'xs', 'sm', 'lg'];
const ICON_SIZES: readonly IconButtonSize[] = ['icon', 'icon-xs', 'icon-sm', 'icon-lg'];
const VARIANT_FILL_KEYS = ['surface', 'destructive'] as const;

// P-BRUTALIST-BUTTON-VISUAL-GRAMMAR
const BUTTON_BASE_TOKENS = `group/brutalist-button inline-flex shrink-0 items-center justify-center gap-2 font-sans font-medium ${BRUTALIST_STRUCTURE_TOKENS}`;

/**
 * Solid accent pairs. Background and foreground are always co-selected.
 * Accent foreground stays ink (`*-foreground` = black) in both Light and Dark.
 * P-BRUTALIST-BUTTON-COLOR-PROP, P-BRUTALIST-BUTTON-PAIR-INVARIANT
 */
const SOLID_COLOR_TOKENS: Record<BrutalistButtonColor, string> = {
  main: `${BRUTALIST_STRUCTURE_TOKENS} bg-main text-main-foreground`,
  mint: `${BRUTALIST_STRUCTURE_TOKENS} bg-mint text-mint-foreground`,
  lavender: `${BRUTALIST_STRUCTURE_TOKENS} bg-lavender text-lavender-foreground`,
  coral: `${BRUTALIST_STRUCTURE_TOKENS} bg-coral text-coral-foreground`,
  sky: `${BRUTALIST_STRUCTURE_TOKENS} bg-sky text-sky-foreground`,
};

/**
 * Non-accent fill roles. Surface uses theme CSS variables so a host theme change
 * updates mounted controls without a pointer refresh.
 * P-BRUTALIST-BUTTON-VARIANT-PROP, P-BRUTALIST-BUTTON-PAIR-INVARIANT,
 * P-BRUTALIST-BUTTON-LIVE-THEME
 */
const VARIANT_FILL_TOKENS: Record<'surface' | 'destructive', string> = {
  surface: `${BRUTALIST_STRUCTURE_TOKENS} bg-secondary-background text-foreground`,
  destructive: `${BRUTALIST_STRUCTURE_TOKENS} bg-destructive text-destructive-foreground`,
};

/** Flat no-shadow accent pairs matching neobrutalism.dev's `noShadow` variant. */
const NO_SHADOW_COLOR_TOKENS: Record<BrutalistButtonColor, string> = {
  main: 'bg-main text-main-foreground shadow-none',
  mint: 'bg-mint text-mint-foreground shadow-none',
  lavender: 'bg-lavender text-lavender-foreground shadow-none',
  coral: 'bg-coral text-coral-foreground shadow-none',
  sky: 'bg-sky text-sky-foreground shadow-none',
};

/** noShadow has no depth to travel, so hover changes its fill and press adds the inset ink edge. */
const NO_SHADOW_HOVER_TOKENS: Record<BrutalistButtonColor, string> = {
  main: 'bg-main/80 text-main-foreground',
  mint: 'bg-mint/80 text-mint-foreground',
  lavender: 'bg-lavender/80 text-lavender-foreground',
  coral: 'bg-coral/80 text-coral-foreground',
  sky: 'bg-sky/80 text-sky-foreground',
};
const NO_SHADOW_PRESS_TOKENS = 'shadow-[inset_2px_2px_0_0_#000]';

// P-BRUTALIST-BUTTON-SIZE-PROP
const SIZE_TOKENS: Record<BrutalistButtonSize, string> = {
  default: 'h-10 px-4 text-sm whitespace-nowrap',
  xs: 'h-6 px-2.5 text-xs whitespace-nowrap',
  sm: 'h-9 px-3 text-sm whitespace-nowrap',
  lg: 'h-11 px-8 text-sm whitespace-nowrap',
  icon: 'size-10 whitespace-nowrap',
  'icon-xs': 'h-6 w-6 whitespace-nowrap',
  'icon-sm': 'size-9 whitespace-nowrap',
  'icon-lg': 'h-11 aspect-square whitespace-nowrap',
};

// Proto UI opt-in multiline extension. Pinned default geometry remains unchanged.
const WRAP_SIZE_TOKENS: Record<TextButtonSize, string> = {
  default:
    'min-h-10 h-auto px-4 py-1 text-sm whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
  xs: 'min-h-6 h-auto px-2.5 py-0.5 text-xs whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
  sm: 'min-h-9 h-auto px-3 py-1 text-sm whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
  lg: 'min-h-11 h-auto px-8 py-1 text-sm whitespace-normal min-w-0 max-w-full wrap-anywhere text-center',
};

/** Install the Button behavior and paint once; command composition reuses its disabled handle. */
export function setupBrutalistButton(def: Definition) {
  // P-BRUTALIST-BUTTON-BASE-INHERITANCE (disabled and interaction states from Base Button)
  const button = asButton();
  const { disabled, hovered, focusVisible, pressed } = button;

  // P-BRUTALIST-BUTTON-VARIANT-PROP, P-BRUTALIST-BUTTON-COLOR-PROP,
  // P-BRUTALIST-BUTTON-SIZE-PROP, P-BRUTALIST-BUTTON-DEFAULTS
  const props = def.props.define({
    variant: {
      type: 'enum',
      options: BUTTON_VARIANTS,
      default: 'solid',
      empty: 'fallback',
    },
    color: {
      type: 'enum',
      options: BUTTON_COLORS,
      default: 'main',
      empty: 'fallback',
    },
    size: {
      type: 'enum',
      options: BUTTON_SIZES,
      default: 'default',
      empty: 'fallback',
    },
    wrap: {
      type: 'boolean',
      default: false,
      empty: 'fallback',
    },
  });

  const reducedMotion = def.meta.preference('preference.reducedMotion');

  def.rule({
    when: () => true,
    style: tw(BUTTON_BASE_TOKENS),
  });

  // P-BRUTALIST-BUTTON-MOTION: one CSS clock covers both transform and shadow.
  // The bounded preference lease updates already-mounted controls. Unknown is
  // deliberately static; no resident writer competes for these properties.
  def.rule({
    when: (read) => read.get(reducedMotion) === 'no-preference',
    style: tw(BRUTALIST_ACTION_MOTION_TOKENS),
  });
  def.rule({
    when: (read) => read.get(reducedMotion) !== 'no-preference',
    style: tw('transition-none'),
  });

  // P-BRUTALIST-BUTTON-COLOR-PROP — solid and noShadow color pairs
  for (let i = 0; i < BUTTON_COLORS.length; i++) {
    const color = BUTTON_COLORS[i]!;
    def.rule({
      when: (read) => read.get(props.variant) === 'solid' && read.get(props.color) === color,
      style: tw(SOLID_COLOR_TOKENS[color]),
    });
    def.rule({
      when: (read) => read.get(props.variant) === 'noShadow' && read.get(props.color) === color,
      style: tw(NO_SHADOW_COLOR_TOKENS[color]),
    });
  }

  // P-BRUTALIST-BUTTON-VARIANT-PROP — surface / destructive fills
  for (let i = 0; i < VARIANT_FILL_KEYS.length; i++) {
    const variant = VARIANT_FILL_KEYS[i]!;
    def.rule({
      when: (read) => read.get(props.variant) === variant,
      style: tw(VARIANT_FILL_TOKENS[variant]),
    });
  }

  // P-BRUTALIST-BUTTON-SIZE-PROP & P-BRUTALIST-BUTTON-WRAP
  for (let i = 0; i < TEXT_SIZES.length; i++) {
    const size = TEXT_SIZES[i]!;
    def.rule({
      when: (read) => read.get(props.size) === size && !read.get(props.wrap),
      style: tw(SIZE_TOKENS[size]),
    });
    def.rule({
      when: (read) => read.get(props.size) === size && read.get(props.wrap),
      style: tw(WRAP_SIZE_TOKENS[size]),
    });
  }
  for (let i = 0; i < ICON_SIZES.length; i++) {
    const size = ICON_SIZES[i]!;
    def.rule({
      when: (read) => read.get(props.size) === size,
      style: tw(SIZE_TOKENS[size]),
    });
  }

  // P-BRUTALIST-BUTTON-INTERACTION — hover feedback (omitted for noShadow)
  def.rule({
    when: (read) => read.get(hovered) && read.get(props.variant) !== 'noShadow',
    style: tw(`${BRUTALIST_HOVER_LIFT_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
  });
  for (let i = 0; i < BUTTON_COLORS.length; i++) {
    const color = BUTTON_COLORS[i]!;
    def.rule({
      when: (read) =>
        (read.get(hovered) || read.get(pressed)) &&
        read.get(props.variant) === 'noShadow' &&
        read.get(props.color) === color,
      style: tw(NO_SHADOW_HOVER_TOKENS[color]),
    });
  }
  def.rule({
    when: (read) => read.get(pressed) && read.get(props.variant) === 'noShadow',
    style: tw(NO_SHADOW_PRESS_TOKENS),
  });
  // P-BRUTALIST-BUTTON-INTERACTION — press snap (omitted for noShadow)
  def.rule({
    when: (read) => read.get(pressed) && read.get(props.variant) !== 'noShadow',
    style: tw(`${BRUTALIST_PRESS_TOKENS} ${BRUTALIST_MOTION_HIT_TOKENS}`),
  });
  // P-BRUTALIST-BUTTON-INTERACTION — focus-visible ring
  def.rule({
    when: (read) => read.get(focusVisible),
    style: tw(BRUTALIST_FOCUS_TOKENS),
  });
  // P-BRUTALIST-BUTTON-INTERACTION — disabled
  def.rule({
    when: (read) => read.get(disabled),
    style: tw(BRUTALIST_DISABLED_TOKENS),
  });

  // Intentionally no blanket dark `text-foreground` override.
  // P-BRUTALIST-BUTTON-PAIR-INVARIANT, P-BRUTALIST-BUTTON-LIGHT-DARK:
  // accent pairs are theme-invariant; surface/destructive use CSS variables so a
  // host theme change repaints mounted controls without pointer interaction.
  return button;
}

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
  // P-BRUTALIST-BUTTON-ENTRY
  name: 'brutalist-button',
  setup(def) {
    setupBrutalistButton(def);
    return (r) => r.slot();
  },
});

export default button;
