import type { SliderPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core';
import { asSliderValue } from '@proto.ui/prototypes-base/slider';
import { VALUE } from './knob';
export default definePrototype<SliderPartProps, SliderPartExposes>({
  name: 'liquid-glass-slider-value',
  setup(def) {
    const inherited = asSliderValue();
    def.feedback.style.use(tw(VALUE));
    return inherited.render;
  },
});
