import { definePrototype, tw } from '@proto.ui/core';
import {
  asSliderValuesLabel,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import { LABEL } from './knob';

export default definePrototype<SliderValuesPartProps, SliderValuesPartExposes>({
  name: 'liquid-glass-slider-values-label',
  setup(def) {
    const inherited = asSliderValuesLabel();
    def.feedback.style.use(tw(LABEL));
    return inherited.render;
  },
});
