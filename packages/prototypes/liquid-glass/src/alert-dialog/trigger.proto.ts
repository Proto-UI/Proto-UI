import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_DISABLED, COMMAND_FOCUS } from '../interactive-surface';
import {
  asAlertDialogTrigger,
  type AlertDialogTriggerExposes,
} from '@proto.ui/prototypes-base/alert-dialog';
import type { LiquidGlassAlertDialogProminence, LiquidGlassAlertDialogTriggerProps } from './types';
import {
  EDGE,
  FILL_DESTRUCTIVE,
  FILL_DESTRUCTIVE_STRONG,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

const FILLS: Record<LiquidGlassAlertDialogProminence, string> = {
  regular: FILL_REGULAR,
  prominent: FILL_PROMINENT,
  destructive: FILL_DESTRUCTIVE,
};

export default definePrototype<LiquidGlassAlertDialogTriggerProps, AlertDialogTriggerExposes>({
  name: 'liquid-glass-alert-dialog-trigger',
  modules: asAlertDialogTrigger.modules,
  setup(def) {
    def.props.define({
      variant: {
        type: 'enum',
        options: ['regular', 'prominent', 'destructive'],
        empty: 'fallback',
      },
      material: { type: 'enum', options: ['auto', 'opaque'], empty: 'fallback' },
    });
    def.props.setDefaults({ variant: 'regular', material: 'auto' });
    const behavior = asAlertDialogTrigger();
    const state = behavior.getState!;
    const pressed = state('pressed')!;
    const focusVisible = state('focusVisible')!;
    const disabled = state('disabled')!;

    def.feedback.style.use(tw(GLASS_COMMAND, 'shrink-0 whitespace-nowrap'));
    (Object.keys(FILLS) as LiquidGlassAlertDialogProminence[]).forEach((variant) => {
      def.rule({
        when: (w) => w.prop('variant').eq(variant),
        intent: (i) => i.feedback.style.use(tw(FILLS[variant])),
      });
    });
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
    for (const variant of ['regular', 'prominent', 'destructive'] as const) {
      for (const phase of [false, true]) {
        def.rule({
          when: (w) =>
            w.all(
              w.prop('variant').eq(variant),
              w.prop('material').eq('auto'),
              w.state(disabled).eq(false),
              w.state(pressed).eq(phase)
            ),
          intent: (i) =>
            i.feedback.material.use({
              intent: 'liquid-glass',
              ...(variant !== 'regular' ? { tint: 'style-fill' as const } : {}),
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
        w.all(w.prop('variant').eq('prominent'), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(FILL_PROMINENT_STRONG)),
    });
    def.rule({
      when: (w) =>
        w.all(w.prop('variant').eq('destructive'), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(FILL_DESTRUCTIVE_STRONG)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED, FILL_DISABLED)),
    });
    def.rule({
      when: (w) => w.all(w.prop('variant').eq('regular'), w.state(disabled).eq(true)),
      intent: (i) => i.feedback.style.use(tw(FILL_DISABLED_GLASS)),
    });
    // A disabled glass command stays glass and does not react to touch.
    def.rule({
      when: (w) =>
        w.all(
          w.prop('variant').eq('regular'),
          w.prop('material').eq('auto'),
          w.state(disabled).eq(true)
        ),
      intent: (i) => i.feedback.material.use({ intent: 'liquid-glass' }),
    });
    return behavior.render;
  },
});
