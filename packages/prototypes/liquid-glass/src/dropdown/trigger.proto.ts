import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownTrigger } from '@proto.ui/prototypes-base/dropdown/trigger/proto';
import { moveAsButton } from '../held-button';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

export interface DropdownTriggerProps {
  disabled?: boolean;
  /** Opaque retains the same command paint without requesting optical material. */
  material?: 'auto' | 'opaque';
  /** Visual hierarchy following Apple Liquid Glass HIG regular vs prominent controls. */
  prominence?: 'regular' | 'prominent';
  /** Renders a trailing pull-down chevron indicator when true. */
  indicator?: boolean;
}

const dropdownTrigger = definePrototype({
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
  name: 'liquid-glass-dropdown-trigger',
  setup(def) {
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'] as const,
        default: 'auto',
        empty: 'fallback',
      },
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'] as const,
        default: 'regular',
        empty: 'fallback',
      },
      indicator: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const { disabled, pressed, focusVisible } = asDropdownTrigger();
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');

    def.rule({ when: () => true, style: tw(GLASS_COMMAND, FILL_REGULAR, 'min-w-0') });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent',
      style: tw(FILL_PROMINENT),
    });
    def.rule({
      when: (read) => read.get(props.prominence) === 'prominent' && read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
    // A disabled glass command keeps its glass and grays only its label.
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
    });
    def.rule({
      when: (read) => read.get(disabled) && read.get(props.prominence) === 'regular',
      style: tw(FILL_DISABLED_GLASS),
    });

    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'regular' &&
        !read.get(disabled) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'regular' &&
        !read.get(disabled) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'prominent' &&
        !read.get(disabled) &&
        !read.get(pressed),
      material: {
        intent: 'liquid-glass',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'rest', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'prominent' &&
        !read.get(disabled) &&
        read.get(pressed),
      material: {
        intent: 'liquid-glass',
        tint: 'style-fill',
        deformation: { kind: 'press', phase: 'pressed', contact: 'pointer' },
      },
    });
    def.rule({
      when: (read) =>
        read.get(props.material) === 'auto' &&
        read.get(props.prominence) === 'regular' &&
        read.get(disabled),
      material: { intent: 'liquid-glass' },
    });

    // A held menu button moves as a Button does.
    const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
    moveAsButton(def, held);

    return (r) => [
      r.slot(),
      r.el(
        'span',
        {
          style: r.get(props.indicator) ? tw('pointer-events-none flex shrink-0') : tw('hidden'),
        },
        [
          r.svg.root(
            {
              viewBox: '0 0 24 24',
              'aria-hidden': 'true',
              width: 14,
              height: 14,
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            },
            [r.svg.path({ d: 'm6 9 6 6 6-6' })]
          ),
        ]
      ),
    ];
  },
});

export default dropdownTrigger;
