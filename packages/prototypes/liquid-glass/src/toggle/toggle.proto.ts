import { COMMAND_FOCUS, COMMAND_DISABLED } from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { moveAsButton } from '../held-button';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_FLAT,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
} from '../overlay-surface';
import { FINE_SIZES, SIZES } from '../button-sizes';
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

// A Button that stays on. Its sizes and its answer to the finger are those of Button.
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
        'inline-flex box-border shrink-0 items-center justify-center rounded-full font-sans font-normal whitespace-nowrap select-none cursor-pointer bg-secondary text-secondary-foreground'
      ),
    });

    const profile = def.meta.preference('preference.controlProfile');
    for (let i = 0; i < TOGGLE_SIZES.length; i++) {
      const size = TOGGLE_SIZES[i]!;
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) !== 'fine',
        style: tw(SIZES[size]),
      });
      def.rule({
        when: (read) => read.get(props.size) === size && read.get(profile) === 'fine',
        style: tw(FINE_SIZES[size]),
      });
    }

    // Asked for without glass, it is Apple's flat gray button.
    def.rule({
      when: (read) => read.get(props.material) === 'opaque',
      style: tw(FILL_FLAT),
    });

    // The glass draws its own edge. Without it the shape needs a line.
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    // Forced colors take the fill away, so a stronger line says that it is on.
    def.rule({
      when: (read) => read.get(active) && read.get(forcedColors) === 'active',
      style: tw('border-2'),
    });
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

    return (r) => r.slot();
  },
});

export default toggle;
