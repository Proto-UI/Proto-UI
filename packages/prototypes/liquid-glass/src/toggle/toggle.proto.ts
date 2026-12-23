import {
  COMMAND_HOVER,
  COMMAND_PRESS,
  COMMAND_FOCUS,
  COMMAND_DISABLED,
} from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToggle } from '@proto.ui/prototypes-base/toggle/proto';

export type LiquidGlassToggleSize = 'sm' | 'default' | 'lg';

export interface ToggleProjectionProps {
  active?: boolean;
  defaultActive?: boolean;
  disabled?: boolean;
  /** Opaque is explicit; auto enhances only when the shared host admits material. */
  material?: 'auto' | 'opaque';
  size?: LiquidGlassToggleSize;
}

const TOGGLE_SIZES = ['sm', 'default', 'lg'] as const;
const MATERIAL_MODES = ['auto', 'opaque'] as const;

const SIZE_TOKENS: Record<LiquidGlassToggleSize, string> = {
  sm: 'px-2 py-1.5 text-xs',
  default: 'px-2 py-2 text-sm',
  lg: 'px-3 py-2.5 text-base',
};

// Proto design-language extension, not an Apple component or shader equivalence.
// Active selection and transient pressing remain separate Base-owned facts.
const toggle = definePrototype({
  name: 'liquid-glass-toggle',
  setup(def) {
    const { active, pressed, hovered, focusVisible, disabled } = asToggle();

    const props = def.props.define({
      material: {
        type: 'enum',
        options: MATERIAL_MODES,
        default: 'auto',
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
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-full border font-medium whitespace-nowrap select-none cursor-pointer shadow-sm bg-secondary text-secondary-foreground'
      ),
    });

    for (let i = 0; i < TOGGLE_SIZES.length; i++) {
      const size = TOGGLE_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    // Selection never changes border width or material geometry. A reserved
    // decorative glyph below distinguishes selection without color or text decoration.
    def.rule({
      when: (read) => !read.get(active),
      style: tw('border-border'),
    });
    def.rule({
      when: (read) => read.get(active),
      style: tw('bg-primary text-primary-foreground border-ring'),
    });
    def.rule({
      when: (read) =>
        read.get(hovered) && !read.get(pressed) && !read.get(disabled) && !read.get(focusVisible),
      style: tw(COMMAND_HOVER),
    });
    def.rule({
      when: (read) => read.get(pressed) && !read.get(disabled),
      style: tw(COMMAND_PRESS),
    });

    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });

    // Selection colors remain governed final style. The optional whole-value
    // tint requests host realization; unsupported hosts keep the same state's
    // readable opaque pair instead of silently rendering neutral glass.
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(active) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        !read.get(active) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(active) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        !read.get(disabled) &&
        read.get(active) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        variant: 'regular',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });

    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      // Keep the declared fallback opaque. Whole-host opacity would make its
      // fill/foreground depend on the backdrop and fail shared-provider admission.
      style: tw(COMMAND_DISABLED),
    });

    // Equal noninteractive reserves center the slotted content itself, not the
    // content-plus-check group. Compact symmetric padding avoids adding width
    // merely to balance the marker. Both reserves remain in every active state.
    return (r) =>
      r.el('div', {}, [
        r.el('span', { style: tw('pointer-events-none size-3 shrink-0') }),
        r.slot(),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-3 shrink-0 items-center justify-center') },
          [
            r.svg.root(
              {
                viewBox: '0 0 16 16',
                width: '100%',
                height: '100%',
                'aria-hidden': 'true',
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                opacity: r.get(active) ? 1 : 0,
              },
              [r.svg.path({ d: 'm13 4-7 8-3-3' })]
            ),
          ]
        ),
      ]);
  },
});

export default toggle;
