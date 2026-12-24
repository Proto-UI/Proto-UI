import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { KNOB, KNOB_HELD, KNOB_HELD_VERTICAL, KNOB_MOTION, KNOB_VERTICAL } from './knob';
import { COMMAND_FOCUS } from '../interactive-surface';

export default definePrototype<SliderPartProps, SliderFieldThumbExposes>({
  name: 'liquid-glass-slider-field-thumb',
  modules: asSliderFieldThumb.modules,
  setup(def) {
    const inherited = asSliderFieldThumb();
    const state = inherited.stateHandles!;
    def.feedback.style.use(tw(KNOB), tw(KNOB_MOTION));
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    def.feedback.style.use(tw('left-[calc(var(--pui-display-percentage)*1%)]'));
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw(KNOB_VERTICAL),
          tw('bottom-[calc(var(--pui-display-percentage)*1%)]')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2')
        ),
    });
    def.rule({
      when: (w) => w.state(state.pressed).eq(true),
      intent: (i) => i.feedback.style.use(tw(KNOB_HELD)),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.pressed).eq(true), w.state(state.orientation).eq('vertical')),
      intent: (i) => i.feedback.style.use(tw(KNOB_HELD_VERTICAL)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('cursor-not-allowed')),
    });
    return inherited.render;
  },
});
