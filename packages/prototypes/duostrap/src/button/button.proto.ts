import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';
import {
  duostrapButtonRestFill,
  duostrapButtonInteractiveFill,
  duostrapButtonFlatFill,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonDefaultSize,
  duostrapButtonPressed,
} from './paint';

export type DuostrapButtonVariant =
  | 'default'
  | 'primary'
  | 'warning'
  | 'danger'
  | 'success'
  | 'info'
  | 'inverse';
export type DuostrapButtonSize = 'default' | 'large' | 'small' | 'mini';

export interface ButtonProjectionProps {
  variant?: DuostrapButtonVariant;
  size?: DuostrapButtonSize;
  disabled?: boolean;
  /** Opt-in blue navigation palette; Base still owns the command interaction. */
  colorContext?: 'default' | 'navbar';
  /** Allow long labels to grow vertically instead of forcing one clipped line. */
  wrap?: boolean;
}

const BUTTON_VARIANTS = [
  'default',
  'primary',
  'warning',
  'danger',
  'success',
  'info',
  'inverse',
] as const;
const BUTTON_SIZES = ['default', 'large', 'small', 'mini'] as const;
const COLOR_CONTEXTS = ['default', 'navbar'] as const;

// v2.3.2 keeps a 20px line height in every size. All size-dependent
// dimensions are exclusive rules, including default, so no size competes.
const SIZE_TOKENS: Record<DuostrapButtonSize, string> = {
  default: duostrapButtonDefaultSize,
  large: 'px-[19px] py-[11px] text-[17.5px] rounded-[6px]',
  small: 'px-[10px] py-[2px] text-[11.9px] rounded-[3px]',
  mini: 'px-[6px] py-[0px] text-[10.5px] rounded-[3px]',
};

// Independently expressed Proto UI projection of Bootstrap v2.3.2 buttons.less.
// Changed from upstream: Base owns all interaction/a11y; original pixel dimensions,
// a stronger focus ring, reduced-motion cancellation, no legacy browser hacks or jQuery plugin.
// Upstream source attribution and license: ../../THIRD_PARTY_NOTICES.md.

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
  name: 'duostrap-button',
  setup(def) {
    const { hovered, pressed, focused, focusVisible, disabled } = asButton();

    const props = def.props.define({
      variant: {
        type: 'enum',
        options: BUTTON_VARIANTS,
        default: 'default',
        empty: 'fallback',
      },
      size: {
        type: 'enum',
        options: BUTTON_SIZES,
        default: 'default',
        empty: 'fallback',
      },
      colorContext: {
        type: 'enum',
        options: COLOR_CONTEXTS,
        default: 'default',
        empty: 'fallback',
      },
      wrap: {
        type: 'boolean',
        default: false,
        empty: 'fallback',
      },
    });

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center border font-normal leading-[20px] select-none cursor-pointer transition-none'
      ),
    });
    // buttons.less deliberately animates only entry into hover/focus. Removing
    // this Rule cancels interpolation immediately; no reverse transition or
    // extra event/timer owner is introduced. The Web style projection owns the
    // host's reduced-motion override for this finite paint-only transition.
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'default' &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(focused)),
      style: tw('transition-[background-position] duration-100 ease-linear'),
    });
    def.rule({
      when: (read) => !read.get(props.wrap),
      style: tw('whitespace-nowrap'),
    });
    def.rule({
      when: (read) => read.get(props.wrap),
      style: tw('h-auto min-h-8 whitespace-normal'),
    });
    for (let i = 0; i < BUTTON_SIZES.length; i++) {
      const size = BUTTON_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }
    def.rule({
      when: (read) => read.get(props.colorContext) === 'default',
      style: tw(duostrapButtonRaised),
    });
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'default' && read.get(props.variant) === 'default',
      style: tw(
        'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'default' && read.get(props.variant) !== 'default',
      style: tw(
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    });
    for (let i = 0; i < BUTTON_VARIANTS.length; i++) {
      const variant = BUTTON_VARIANTS[i]!;
      // State paint is exclusive: disabled/pressed flatten the image; hover or
      // any focus preserves it at the upstream endpoint. The separate finite
      // transition Rule controls entry interpolation without changing paint.
      def.rule({
        when: (read) =>
          read.get(props.colorContext) === 'default' &&
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          !read.get(hovered) &&
          !read.get(focused),
        style: tw(duostrapButtonRestFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.colorContext) === 'default' &&
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          (read.get(hovered) || read.get(focused)),
        style: tw(duostrapButtonInteractiveFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.colorContext) === 'default' &&
          read.get(props.variant) === variant &&
          (read.get(disabled) || (read.get(pressed) && !read.get(hovered) && !read.get(focused))),
        style: tw(duostrapButtonFlatFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.colorContext) === 'default' &&
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          read.get(pressed) &&
          (read.get(hovered) || read.get(focused)),
        style: tw(duostrapButtonPressedFill[variant]),
      });
    }
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(props.colorContext) === 'default' && read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring ring-offset-2 ring-offset-background'),
    });
    // A family-owned navigation palette. Its transparent resting state keeps
    // commands in one navbar; observed Base states supply all feedback.
    def.rule({
      when: (read) => read.get(props.colorContext) === 'navbar',
      style: tw('border-transparent text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'navbar' &&
        (read.get(disabled) || (!read.get(pressed) && !read.get(hovered) && !read.get(focused))),
      style: tw('bg-transparent shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'navbar' &&
        !read.get(disabled) &&
        !read.get(pressed) &&
        (read.get(hovered) || read.get(focused)),
      style: tw('bg-black/10 shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.colorContext) === 'navbar' && !read.get(disabled) && read.get(pressed),
      style: tw('bg-black/20'),
    });
    def.rule({
      when: (read) => read.get(props.colorContext) === 'navbar' && read.get(focusVisible),
      style: tw('forced-colors-focus-outline ring-2 ring-white ring-offset-0'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 pointer-events-none cursor-default shadow-none'),
    });

    return (r) => r.slot();
  },
});

export default button;
