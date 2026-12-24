import { definePrototype, tw } from '@proto.ui/core';
import {
  asDialogTrigger,
  type DialogTriggerProps,
  type DialogTriggerExposes,
} from '@proto.ui/prototypes-base/dialog';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

export type LiquidGlassDialogTriggerProps = DialogTriggerProps & {
  prominence?: 'regular' | 'prominent';
  /** Auto enhances only when all live preference/support inputs are affirmative. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassDialogTriggerProps, DialogTriggerExposes>({
  name: 'liquid-glass-dialog-trigger',
  setup(def) {
    const behavior = asDialogTrigger();
    def.props.define({
      prominence: { type: 'enum', empty: 'fallback', options: ['regular', 'prominent'] },
      material: { type: 'enum', empty: 'fallback', options: ['auto', 'opaque'] },
    });
    def.props.setDefaults({ prominence: 'regular', material: 'auto' });

    def.feedback.style.use(tw(GLASS_COMMAND, 'shrink-0'));
    def.feedback.style.use(tw(FILL_REGULAR));
    def.rule({
      when: (w) => w.prop('prominence').eq('prominent'),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT)),
    });

    const state = behavior.getState!;
    const pressed = state('pressed')!;
    const focusVisible = state('focusVisible')!;
    const disabled = state('disabled')!;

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
      for (const phase of [false, true]) {
        def.rule({
          when: (w) =>
            w.all(
              w.prop('prominence').eq(prominence),
              w.prop('material').eq('auto'),
              w.state(disabled).eq(false),
              w.state(pressed).eq(phase)
            ),
          intent: (i) =>
            i.feedback.material.use({
              intent: 'liquid-glass',
              ...(prominence === 'prominent' ? { tint: 'style-fill' as const } : {}),
              deformation: {
                kind: 'press',
                phase: phase ? 'pressed' : 'rest',
                contact: 'pointer',
              },
            }),
        });
      }
    }

    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) =>
        w.all(w.prop('prominence').eq('prominent'), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED, FILL_DISABLED)),
    });
    def.rule({
      when: (w) => w.all(w.prop('prominence').eq('regular'), w.state(disabled).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FILL_DISABLED_GLASS)),
    });
    // A disabled glass command stays glass and does not react to touch.
    def.rule({
      when: (w) =>
        w.all(
          w.prop('prominence').eq('regular'),
          w.prop('material').eq('auto'),
          w.state(disabled).eq(true)
        ),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
  },
});
