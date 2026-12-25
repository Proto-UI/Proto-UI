import type { SliderPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider';
import { LABEL } from './knob';
export default definePrototype<SliderPartProps, SliderPartExposes>({
  name: 'liquid-glass-slider-label',
  setup(def) {
    const inherited = asSliderLabel();
    def.feedback.style.use(tw(LABEL));
    return inherited.render;
  },
});
