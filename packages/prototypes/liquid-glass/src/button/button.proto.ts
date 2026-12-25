import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { HELD_GROWTH, PRESS, RELEASE } from '../held-button';
import { TYPE_BODY, TYPE_FINE_BODY, TYPE_FINE_SMALL, TYPE_SUBHEAD } from '../type-scale';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';

export type LiquidGlassButtonVariant = 'regular' | 'prominent' | 'destructive';
export type LiquidGlassButtonSize = 'sm' | 'default' | 'lg' | 'icon-sm' | 'icon' | 'icon-lg';

export interface ButtonProjectionProps {
  variant?: LiquidGlassButtonVariant;
  size?: LiquidGlassButtonSize;
  wrap?: boolean;
  disabled?: boolean;
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
}

const BUTTON_VARIANTS = ['regular', 'prominent', 'destructive'] as const;
const BUTTON_SIZES = ['sm', 'default', 'lg', 'icon-sm', 'icon', 'icon-lg'] as const;
const MATERIAL_MODES = ['auto', 'opaque'] as const;

// Explicit optical intent uses the shared host provider. The same final opaque
// fill remains available without a source; CSS blur is not a substitute.
const FILLS: Record<LiquidGlassButtonVariant, string> = {
  regular: 'bg-secondary text-secondary-foreground',
  prominent: 'bg-primary text-primary-foreground',
  destructive: 'bg-destructive text-destructive-foreground',
};

// Apple's colours for increased contrast. A label on them reaches 4.5:1.
const STRONG_FILLS: Record<LiquidGlassButtonVariant, string> = {
  regular: 'bg-secondary text-secondary-foreground',
  prominent: 'bg-primary-strong text-strong-foreground',
  destructive: 'bg-destructive-strong text-strong-foreground',
};

// What a held button shows when it may not grow.
const PRESSED_FILLS: Record<LiquidGlassButtonVariant, string> = {
  regular: 'bg-fill-pressed',
  prominent: 'bg-primary-strong',
  destructive: 'bg-destructive-strong',
};
const STRONG_PRESSED_FILLS: Record<LiquidGlassButtonVariant, string> = {
  regular: 'bg-fill-pressed',
  prominent: 'bg-primary-strong/80',
  destructive: 'bg-destructive-strong/80',
};

// Apple's glass buttons in the iOS 26.2 simulator: 28, 34 and 50 px high, side
// padding 10, 12 and 20, labels 15, 17 and 17 px. Padding, not a fixed height,
// gives the height, so that a wrapped label can grow. Icon buttons are circles
// of the same heights.
const SIZES: Record<LiquidGlassButtonSize, string> = {
  sm: `px-2.5 py-1 gap-1.5 ${TYPE_SUBHEAD}`,
  default: `px-3 py-1.5 gap-1.5 ${TYPE_BODY}`,
  lg: `px-5 py-3.5 gap-2 ${TYPE_BODY}`,
  'icon-sm': `size-7 p-0 ${TYPE_SUBHEAD}`,
  icon: `size-[2.125rem] p-0 ${TYPE_BODY}`,
  'icon-lg': `size-[3.125rem] p-0 ${TYPE_BODY}`,
};

// Buttons of macOS 26: 20, 24 and 28 px high, side padding 10, 12 and 14. The two smaller ones
// are rounded rectangles. Icon buttons are circles of the same heights.
const FINE_SIZES: Record<LiquidGlassButtonSize, string> = {
  sm: `px-2.5 py-[3px] gap-1 rounded-[5px] ${TYPE_FINE_SMALL}`,
  default: `px-3 py-1 gap-1 rounded-[6px] ${TYPE_FINE_BODY}`,
  lg: `px-3.5 py-1.5 gap-1.5 ${TYPE_FINE_BODY}`,
  'icon-sm': `size-5 p-0 ${TYPE_FINE_SMALL}`,
  icon: `size-6 p-0 ${TYPE_FINE_BODY}`,
  'icon-lg': `size-7 p-0 ${TYPE_FINE_BODY}`,
};

const button = definePrototype({
  name: 'liquid-glass-button',
  setup(def) {
    const { pressed, focusVisible, disabled } = asButton();

    const props = def.props.define({
      variant: {
        type: 'enum',
        options: BUTTON_VARIANTS,
        default: 'regular',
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
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
        empty: 'fallback',
      },
    });

    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex box-border shrink-0 items-center justify-center rounded-full font-sans font-normal select-none cursor-pointer'
      ),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw('border border-muted-foreground'),
    });
    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) !== 'fine',
        style: tw(SIZES[size]),
      });
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) === 'fine',
        style: tw(FINE_SIZES[size]),
      });
    }
    def.rule({
      when: (read) => !read.get(props.wrap),
      style: tw('whitespace-nowrap'),
    });
    def.rule({
      when: (read) => read.get(props.wrap),
      style: tw('whitespace-normal min-w-0 max-w-full wrap-anywhere text-center'),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          read.get(contrast) !== 'more',
        style: tw(FILLS[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          read.get(contrast) === 'more',
        style: tw(STRONG_FILLS[variant]),
      });
    }
    const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
    def.view.motion({
      grow: def.derive('grow', (read) =>
        read.get(held) && read.get(reducedMotion) === 'no-preference' ? HELD_GROWTH : 0
      ),
      response: def.derive('response', (read) =>
        read.get(held) ? PRESS.response : RELEASE.response
      ),
      damping: def.derive('damping', (read) => (read.get(held) ? PRESS.damping : RELEASE.damping)),
      pull: def.derive('pull', (read) => (read.get(held) ? 1 : 0)),
      // The light makes the label paler, so it stays away when more contrast is asked for.
      light: def.derive('light', (read) =>
        read.get(held) && read.get(contrast) !== 'more' && read.get(forcedColors) !== 'active'
          ? 1
          : 0
      ),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          read.get(held) &&
          read.get(reducedMotion) !== 'no-preference' &&
          read.get(contrast) !== 'more',
        style: tw(PRESSED_FILLS[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          read.get(held) &&
          read.get(reducedMotion) !== 'no-preference' &&
          read.get(contrast) === 'more',
        style: tw(STRONG_PRESSED_FILLS[variant]),
      });
    }
    def.rule({
      when: (read) => read.get(disabled) && read.get(props.variant) === 'regular',
      style: tw('bg-secondary text-disabled-foreground'),
    });
    def.rule({
      when: (read) => read.get(disabled) && read.get(props.variant) !== 'regular',
      style: tw('bg-disabled-fill text-disabled-fill-foreground'),
    });
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    // Prominence selects only style-owned tint; Base remains the sole input owner.
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      const restCandidate =
        variant === 'regular'
          ? {
              intent: 'liquid-glass' as const,
              variant: 'regular' as const,
              deformation: {
                kind: 'press' as const,
                phase: 'rest' as const,
                contact: 'pointer' as const,
              },
            }
          : {
              intent: 'liquid-glass' as const,
              variant: 'regular' as const,
              tint: 'style-fill' as const,
              deformation: {
                kind: 'press' as const,
                phase: 'rest' as const,
                contact: 'pointer' as const,
              },
            };
      const pressedCandidate =
        variant === 'regular'
          ? {
              intent: 'liquid-glass' as const,
              variant: 'regular' as const,
              deformation: {
                kind: 'press' as const,
                phase: 'pressed' as const,
                contact: 'pointer' as const,
              },
            }
          : {
              intent: 'liquid-glass' as const,
              variant: 'regular' as const,
              tint: 'style-fill' as const,
              deformation: {
                kind: 'press' as const,
                phase: 'pressed' as const,
                contact: 'pointer' as const,
              },
            };
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          read.get(props.material) === 'auto' &&
          !read.get(disabled) &&
          !read.get(pressed),
        material: restCandidate,
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          read.get(props.material) === 'auto' &&
          !read.get(disabled) &&
          read.get(pressed),
        material: pressedCandidate,
      });
    }
    // A disabled regular Button stays glass and does not react to touch.
    def.rule({
      when: (read) =>
        read.get(props.variant) === 'regular' &&
        read.get(props.material) === 'auto' &&
        read.get(disabled),
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default button;
