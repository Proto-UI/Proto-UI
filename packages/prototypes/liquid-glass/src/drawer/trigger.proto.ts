import { definePrototype, tw } from '@proto.ui/core';
import { COMMAND_BLOCKED, COMMAND_FOCUS } from '../interactive-surface';
import { asDrawerTrigger, type DrawerTriggerExposes } from '@proto.ui/prototypes-base/drawer';
import type { DrawerTriggerProps } from './types';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';

export default definePrototype<DrawerTriggerProps, DrawerTriggerExposes>({
  name: 'liquid-glass-drawer-trigger',
  setup(def) {
    const behavior = asDrawerTrigger();
    def.props.define({
      material: { type: 'enum', empty: 'fallback', options: ['auto', 'opaque'] },
      variant: { type: 'enum', empty: 'fallback', options: ['regular', 'prominent'] },
    });
    def.props.setDefaults({ material: 'auto', variant: 'regular' });
    def.feedback.style.use(tw(GLASS_COMMAND, 'shrink-0 whitespace-nowrap'));
    def.rule({
      when: (w) => w.prop('variant').eq('regular'),
      intent: (i) => i.feedback.style.use(tw(FILL_REGULAR)),
    });
    def.rule({
      when: (w) => w.prop('variant').eq('prominent'),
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
    for (const variant of ['regular', 'prominent'] as const) {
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
              ...(variant === 'prominent' ? { tint: 'style-fill' as const } : {}),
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
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_BLOCKED, FILL_DISABLED)),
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
