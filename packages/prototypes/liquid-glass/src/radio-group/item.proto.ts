import { definePrototype, tw } from '@proto.ui/core';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group';
import {
  CHOICE_DISABLED,
  CHOICE_ON,
  CHOICE_ON_STRONG,
  CHOICE_STRONG,
  RADIO,
} from '../choice-paint';
import { COMMAND_FOCUS } from '../interactive-surface';
import type { LiquidGlassRadioGroupItemExposes, LiquidGlassRadioGroupItemProps } from './types';

// Base owns value requests, roving focus, activation, cancellation and disabled.
export default definePrototype<LiquidGlassRadioGroupItemProps, LiquidGlassRadioGroupItemExposes>({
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
  name: 'liquid-glass-radio-group-item',
  modules: asRadioGroupItem.modules,
  setup(def) {
    const inherited = asRadioGroupItem();
    const state = inherited.stateHandles;
    if (!state)
      throw new Error('[liquid-glass-radio-group-item] Base Radio Item states are required.');
    const { checked, disabled, focusVisible } = state;

    def.feedback.style.use(tw(RADIO));
    def.rule({
      when: (w) => w.all(w.state(checked).eq(false), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(CHOICE_STRONG)),
    });
    def.rule({
      when: (w) => w.state(checked).eq(true),
      intent: (i) => i.feedback.style.use(tw(CHOICE_ON)),
    });
    def.rule({
      when: (w) => w.all(w.state(checked).eq(true), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(CHOICE_ON_STRONG)),
    });
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw(CHOICE_DISABLED)),
    });
    return inherited.render;
  },
});
