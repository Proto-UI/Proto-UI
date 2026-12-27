import { definePrototype, tw } from '@proto.ui/core';
import {
  asSliderValuesValue,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import { VALUE } from './knob';

export default definePrototype<SliderValuesPartProps, SliderValuesPartExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-slider-values-value',
  setup(def) {
    const inherited = asSliderValuesValue();
    def.feedback.style.use(tw(VALUE));
    return inherited.render;
  },
});
