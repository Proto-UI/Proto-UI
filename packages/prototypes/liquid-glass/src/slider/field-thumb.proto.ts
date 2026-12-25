import { definePrototype } from '@proto.ui/core';
import {
  asSliderFieldThumb,
  type SliderPartProps,
  type SliderFieldThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import { setupKnob } from './knob';

export type LiquidGlassSliderFieldThumbProps = SliderPartProps & {
  /** `opaque` keeps the knob white while it is held. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassSliderFieldThumbProps, SliderFieldThumbExposes>({
  name: 'liquid-glass-slider-field-thumb',
  modules: asSliderFieldThumb.modules,
  setup(def) {
    const inherited = asSliderFieldThumb();
    const state = inherited.stateHandles!;
    setupKnob(def, state, state.pressed, 'scalar');
    return inherited.render;
  },
});
