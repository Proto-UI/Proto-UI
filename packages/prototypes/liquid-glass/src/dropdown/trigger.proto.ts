import { COMMAND_FOCUS_INSET, COMMAND_DISABLED_FOCUSABLE } from '../interactive-surface';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asDropdownTrigger,
  type DropdownTriggerProps as BaseDropdownTriggerProps,
  type DropdownTriggerExposes,
} from '@proto.ui/prototypes-base/dropdown';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

export interface DropdownTriggerProps extends BaseDropdownTriggerProps {
  /** Opaque retains the same command paint without requesting optical material. */
  material?: 'auto' | 'opaque';
  /** Visual hierarchy following Apple Liquid Glass HIG regular vs prominent controls. */
  prominence?: 'regular' | 'prominent';
  /** Renders a trailing pull-down chevron indicator when true. */
  indicator?: boolean;
}

export default definePrototype<DropdownTriggerProps, DropdownTriggerExposes>({
  name: 'liquid-glass-dropdown-trigger',
  modules: asDropdownTrigger.modules,
  setup(def) {
    def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
      prominence: { type: 'enum', options: ['regular', 'prominent'], empty: 'fallback' },
      indicator: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ material: 'auto', prominence: 'regular', indicator: false });
    const behavior = asDropdownTrigger();
    const state = behavior.stateHandles;
    if (!state) throw new Error('Dropdown Trigger capture missing');
    // One shared optical slot consumes the existing Dropdown command state.
    // Unsupported source/host/preferences retain the complete opaque recipe.
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (w) =>
        w.any(
          w.meta('preference.contrast').eq('more'),
          w.meta('preference.forcedColors').eq('active')
        ),
      intent: (i) => i.feedback.style.use(tw(EDGE)),
    });
    def.feedback.material.declare({
      version: 2,
      shape: { kind: 'rounded-rect', geometry: 'style' },
      source: { kind: 'in-app-backdrop' },
      fallback: { fill: 'style', foreground: 'style' },
    });
    for (const prominence of ['regular', 'prominent'] as const) {
      for (const isPressed of [false, true]) {
        def.rule({
          when: (w) =>
            w.all(
              w.prop('prominence').eq(prominence),
              w.prop('material').eq('auto'),
              w.state(state.pressed).eq(isPressed),
              w.state(state.disabled).eq(false)
            ),
          intent: (i) =>
            i.feedback.material.use({
              intent: 'liquid-glass',
              ...(prominence === 'prominent' ? { tint: 'style-fill' as const } : {}),
              deformation: {
                kind: 'press',
                phase: isPressed ? 'pressed' : 'rest',
                contact: 'pointer',
              },
            }),
        });
      }
    }
    def.feedback.style.use(tw(GLASS_COMMAND, FILL_REGULAR, 'min-w-0'));
    def.rule({
      when: (w) => w.prop('prominence').eq('prominent'),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    def.rule({
      when: (w) =>
        w.all(w.prop('prominence').eq('prominent'), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      // Preserve the complete opaque fallback and governed foreground contrast.
      // Whole-host opacity composites both over an uncontrolled backdrop.
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED)),
    });
    def.rule({
      when: (w) => w.all(w.prop('prominence').eq('regular'), w.state(state.disabled).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FILL_DISABLED_GLASS)),
    });
    // A disabled glass command stays glass and does not react to touch.
    def.rule({
      when: (w) =>
        w.all(
          w.prop('prominence').eq('regular'),
          w.prop('material').eq('auto'),
          w.state(state.disabled).eq(true)
        ),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    def.props.watch(['indicator'], (run) => {
      run.update();
    });
    return (renderer) => {
      const props = renderer.read.props.get();
      return [
        renderer.r.slot(),
        props.indicator === true
          ? renderer.svg.root(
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
              renderer.svg.path({ d: 'm6 9 6 6 6-6' })
            )
          : null,
      ];
    };
  },
});
