import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggle } from '@proto.ui/prototypes-base/toggle/proto';
import {
  duostrapButtonDefaultSize,
  duostrapButtonFlatFill,
  duostrapButtonInteractiveFill,
  duostrapButtonPressed,
  duostrapButtonPressedFill,
  duostrapButtonRaised,
  duostrapButtonRestFill,
} from '../button/paint';

export type DuostrapToggleVariant =
  | 'default'
  | 'primary'
  | 'warning'
  | 'danger'
  | 'success'
  | 'info'
  | 'inverse';
export type DuostrapToggleSize = 'default' | 'large' | 'small' | 'mini';

const TOGGLE_VARIANTS = [
  'default',
  'primary',
  'warning',
  'danger',
  'success',
  'info',
  'inverse',
] as const;
const TOGGLE_SIZES = ['default', 'large', 'small', 'mini'] as const;

const SIZE_TOKENS: Record<DuostrapToggleSize, string> = {
  default: duostrapButtonDefaultSize,
  large: 'px-[19px] py-[11px] text-[17.5px] rounded-[6px]',
  small: 'px-[10px] py-[2px] text-[11.9px] rounded-[3px]',
  mini: 'px-[6px] py-[0px] text-[10.5px] rounded-[3px]',
};

// Design-language extension: Base Toggle owns active state; Duostrap
// stateful .btn is only the visual reference, not a copied jQuery behavior.
// Source attribution: ../../THIRD_PARTY_NOTICES.md.
const toggle = definePrototype({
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
  name: 'duostrap-toggle',
  setup(def) {
    const { active, disabled, hovered, focused, focusVisible, pressed } = asToggle();

    const props = def.props.define({
      variant: {
        type: 'enum',
        options: TOGGLE_VARIANTS,
        default: 'default',
        empty: 'fallback',
      },
      size: {
        type: 'enum',
        options: TOGGLE_SIZES,
        default: 'default',
        empty: 'fallback',
      },
    });

    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center gap-1 border font-sans font-normal leading-[20px] text-center align-middle whitespace-nowrap select-none cursor-pointer transition-none',
        duostrapButtonRaised
      ),
    });

    for (let i = 0; i < TOGGLE_SIZES.length; i++) {
      const size = TOGGLE_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    def.rule({
      when: (read) => read.get(props.variant) === 'default',
      style: tw(
        'text-paint-[#333_0_1px_1px_rgb(255_255_255/75%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(props.variant) !== 'default',
      style: tw(
        'text-paint-[#fff_0_-1px_0_rgb(0_0_0/25%)] border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_rgb(0_0_0/25%)_rgb(0_0_0/10%)]'
      ),
    });

    def.rule({
      when: (read) => !read.get(disabled) && (read.get(hovered) || read.get(focused)),
      style: tw('transition-[background-position] duration-100 ease-linear'),
    });

    for (let i = 0; i < TOGGLE_VARIANTS.length; i++) {
      const variant = TOGGLE_VARIANTS[i]!;
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          !read.get(active) &&
          !read.get(hovered) &&
          !read.get(focused),
        style: tw(duostrapButtonRestFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          !read.get(pressed) &&
          !read.get(active) &&
          (read.get(hovered) || read.get(focused)),
        style: tw(duostrapButtonInteractiveFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          (read.get(disabled) ||
            ((read.get(pressed) || read.get(active)) && !read.get(hovered) && !read.get(focused))),
        style: tw(duostrapButtonFlatFill[variant]),
      });
      def.rule({
        when: (read) =>
          read.get(props.variant) === variant &&
          !read.get(disabled) &&
          (read.get(pressed) || read.get(active)) &&
          (read.get(hovered) || read.get(focused)),
        style: tw(duostrapButtonPressedFill[variant]),
      });
    }

    def.rule({
      when: (read) => !read.get(disabled) && (read.get(pressed) || read.get(active)),
      style: tw(duostrapButtonPressed),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'outline-none ring-2 ring-ring ring-offset-2 ring-offset-background forced-colors-focus-outline'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65 pointer-events-none cursor-default shadow-none'),
    });

    return (r) => r.slot();
  },
});

export default toggle;
