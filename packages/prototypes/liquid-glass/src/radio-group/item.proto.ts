import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asRadioGroupItem } from '@proto.ui/prototypes-base/radio-group';
import {
  CHOICE_DISABLED,
  CHOICE_ON,
  CHOICE_ON_STRONG,
  CHOICE_STRONG,
  RADIO,
} from '../choice-paint';
import { projectBase, useBaseVisual } from '../field/base-projection';
import { COMMAND_FOCUS } from '../interactive-surface';
import type { LiquidGlassRadioGroupItemExposes, LiquidGlassRadioGroupItemProps } from './types';

// Base owns value requests, roving focus, activation, cancellation and disabled.
const prototype = definePrototype({
  name: 'liquid-glass-radio-group-item',
  setup(def) {
    const inherited = asRadioGroupItem();
    const state = inherited.stateHandles;
    if (!state)
      throw new Error('[liquid-glass-radio-group-item] Base Radio Item states are required.');
    const { checked, disabled, focusVisible } = state;

    def.rule({ when: () => true, style: tw(RADIO) });
    // Checked, focus and disabled are the Base Item's Core states.
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.all(w.state(checked).eq(false), w.meta('preference.contrast').eq('more')),
        intent: (i) => i.feedback.style.use(tw(CHOICE_STRONG)),
      });
      base.rule({
        when: (w) => w.state(checked).eq(true),
        intent: (i) => i.feedback.style.use(tw(CHOICE_ON)),
      });
      base.rule({
        when: (w) => w.all(w.state(checked).eq(true), w.meta('preference.contrast').eq('more')),
        intent: (i) => i.feedback.style.use(tw(CHOICE_ON_STRONG)),
      });
      base.rule({
        when: (w) => w.state(focusVisible).eq(true),
        intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
      });
      base.rule({
        when: (w) => w.state(disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw(CHOICE_DISABLED)),
      });
    });
    return (r) => r.slot();
  },
});

export default projectBase<LiquidGlassRadioGroupItemProps, LiquidGlassRadioGroupItemExposes>(
  prototype,
  asRadioGroupItem.modules
);
