import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { moveAsButton } from '../held-button';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
} from '../overlay-surface';
import { TYPE_BODY, TYPE_SUBHEAD } from '../type-scale';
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
  sm: `px-2.5 py-1 ${TYPE_SUBHEAD}`,
  default: `px-3 py-1.5 ${TYPE_BODY}`,
  lg: `px-5 py-3.5 ${TYPE_BODY}`,
};

// A Button that stays on. Its sizes and its answer to the finger are those of Button.
const toggle = definePrototype({
  name: 'liquid-glass-toggle',
  setup(def) {
    const { active, pressed, focusVisible, disabled } = asToggle();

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
        'inline-flex box-border shrink-0 items-center justify-center gap-2 rounded-full font-sans font-normal whitespace-nowrap select-none cursor-pointer bg-secondary text-secondary-foreground'
      ),
    });

    for (let i = 0; i < TOGGLE_SIZES.length; i++) {
      const size = TOGGLE_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size,
        style: tw(SIZE_TOKENS[size]),
      });
    }

    // The glass draws its own edge. Without it the shape needs a line.
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    // The tick below says that it is on, without relying on color.
    def.rule({
      when: (read) => read.get(active),
      style: tw(FILL_PROMINENT),
    });
    def.rule({
      when: (read) => read.get(active) && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    moveAsButton(
      def,
      def.derive('held', (read) => read.get(pressed) && !read.get(disabled))
    );

    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });

    // Selection colors remain governed final style. The optional whole-value
    // tint requests host realization; unsupported hosts keep the same state's
    // readable opaque pair instead of silently rendering neutral glass.
    def.rule({
      when: (read) => read.get(props.material) === 'auto' && !read.get(active),
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' && read.get(active) && !read.get(disabled),
      material: { intent: 'liquid-glass', variant: 'regular', tint: 'style-fill' },
    });

    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED, FILL_DISABLED),
    });
    // Off and disabled, it keeps its glass and grays only its label.
    def.rule({
      when: (read) => read.get(disabled) && !read.get(active),
      style: tw(FILL_DISABLED_GLASS),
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
