import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectTrigger } from '@proto.ui/prototypes-base/select';
import { FINE_SIZES, SIZES } from '../button-sizes';
import { moveAsButton } from '../held-button';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from '../interactive-surface';
import {
  EDGE,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_REGULAR,
  GLASS_COMMAND,
} from '../overlay-surface';
import { bindBaseFact } from './authoring-facts';
import type { LiquidGlassSelectTriggerProps, LiquidGlassSelectTriggerExposes } from './types';

export default definePrototype({
  name: 'liquid-glass-select-trigger',
  setup(def) {
    const state = asSelectTrigger().stateHandles;
    if (!state)
      throw new Error('[liquid-glass-select-trigger] Required Base state handles are missing.');
    const disabled = def.state.define('disabled', { initialize: () => state.disabled.get() });
    bindBaseFact(def, 'disabled', disabled, state.disabled);
    const pressed = def.state.define('pressed', { initialize: () => state.pressed.get() });
    bindBaseFact(def, 'pressed', pressed, state.pressed);
    const focusVisible = def.state.define('focusVisible', {
      initialize: () => state.focusVisible.get(),
    });
    bindBaseFact(def, 'focusVisible', focusVisible, state.focusVisible);
    const covered = def.state.define('covered', { initialize: () => state.covered.get() });
    bindBaseFact(def, 'covered', covered, state.covered);
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forced = def.meta.preference('preference.forcedColors');
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({ when: () => true, style: tw(GLASS_COMMAND, 'shrink-0') });
    // As high as a Button beside it.
    def.rule({ when: () => true, style: tw(SIZES.default) });
    def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(FINE_SIZES.default) });
    def.rule({ when: () => true, style: tw(FILL_REGULAR) });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forced) === 'active',
      style: tw(EDGE),
    });
    def.rule({ when: (read) => read.get(focusVisible), style: tw(COMMAND_FOCUS) });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED),
    });
    // A disabled glass command keeps its glass and grays only its label.
    def.rule({ when: (read) => read.get(disabled), style: tw(FILL_DISABLED_GLASS) });
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full justify-between whitespace-normal text-start'),
    });
    // The list takes the place of the control. Where it does not grow out of it, the control goes at once.
    def.rule({
      when: (read) =>
        read.get(covered) &&
        (read.get(profile) === 'fine' || read.get(motion) !== 'no-preference'),
      style: tw('opacity-0'),
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    const held = def.derive('held', (read) => read.get(pressed) && !read.get(disabled));
    moveAsButton(def, held);
    return (r) =>
      r.el('div', {}, [
        r.slot(),
        r.el(
          'span',
          { style: tw('pointer-events-none flex size-4 shrink-0 items-center justify-center') },
          [
            r.svg.root(
              {
                viewBox: '0 0 24 24',
                'aria-hidden': 'true',
                width: 16,
                height: 16,
                fill: 'none',
                stroke: 'currentColor',
                strokeWidth: 2,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
              },
              r.svg.path({ d: 'm7 15 5 5 5-5M7 9l5-5 5 5' })
            ),
          ]
        ),
      ]);
  },
}) as Prototype<LiquidGlassSelectTriggerProps, LiquidGlassSelectTriggerExposes>;
