import {
  COMMAND_HOVER,
  COMMAND_PRESS,
  COMMAND_FOCUS,
  COMMAND_DISABLED,
} from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';

export type LiquidGlassButtonVariant = 'regular' | 'prominent' | 'destructive';
export type LiquidGlassButtonSize = 'sm' | 'default' | 'lg' | 'icon';

export interface ButtonProjectionProps {
  variant?: LiquidGlassButtonVariant;
  size?: LiquidGlassButtonSize;
  wrap?: boolean;
  disabled?: boolean;
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
}

const BUTTON_VARIANTS = ['regular', 'prominent', 'destructive'] as const;
const BUTTON_SIZES = ['sm', 'default', 'lg', 'icon'] as const;
const MATERIAL_MODES = ['auto', 'opaque'] as const;

// Explicit optical intent uses the shared host provider. The same final opaque
// fill remains available without a source; CSS blur is not a substitute.
const FILLS: Record<LiquidGlassButtonVariant, string> = {
  regular: 'bg-secondary text-secondary-foreground',
  prominent: 'bg-primary text-primary-foreground',
  destructive: 'bg-destructive text-destructive-foreground',
};

const SIZES: Record<LiquidGlassButtonSize, string> = {
  sm: 'px-3.5 py-1.5 text-xs gap-1.5',
  default: 'px-5 py-2 text-sm gap-2',
  lg: 'px-6 py-2.5 text-base gap-2',
  icon: 'size-9 p-0',
};

const button = definePrototype({
  name: 'liquid-glass-button',
  setup(def) {
    const { hovered, pressed, focusVisible, disabled } = asButton();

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

    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex box-border shrink-0 items-center justify-center rounded-full border border-border font-medium select-none cursor-pointer shadow-sm'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      // Material withdrawal must restore opaque fallback without interpolating
      // the provider-owned transparent background through unreadable alpha.
      style: tw('transition-shadow duration-150'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZES[size]),
      });
    }
    def.rule({
      when: (read) => !read.get(props.wrap) || read.get(props.size) === 'icon',
      style: tw('whitespace-nowrap'),
    });
    def.rule({
      when: (read) => read.get(props.wrap) && read.get(props.size) !== 'icon',
      style: tw('whitespace-normal min-w-0 max-w-full wrap-anywhere text-center'),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      def.rule({
        when: (read) => read.get(props.variant) === variant,
        style: tw(FILLS[variant]),
      });
    }
    def.rule({
      when: (read) =>
        read.get(hovered) && !read.get(pressed) && !read.get(disabled) && !read.get(focusVisible),
      style: tw(COMMAND_HOVER),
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
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(COMMAND_PRESS),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      // Disabling withdraws interactive elevation immediately, including an
      // in-flight enabled shadow transition.
      style: tw(COMMAND_DISABLED, 'transition-none'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default button;
