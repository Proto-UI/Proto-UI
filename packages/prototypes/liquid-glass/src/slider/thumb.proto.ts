import { definePrototype } from '@proto.ui/core';
import {
  asSliderThumb,
  type SliderPartProps,
  type SliderThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import { setupKnob } from './knob';

export type LiquidGlassSliderThumbProps = SliderPartProps & {
  /** `opaque` keeps the knob white while it is held. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassSliderThumbProps, SliderThumbExposes>({
  name: 'liquid-glass-slider-thumb',
  modules: asSliderThumb.modules,
  setup(def) {
    const inherited = asSliderThumb();
    const state = inherited.stateHandles!;
    setupKnob(def, state, state.pressed, 'scalar');
    return inherited.render;
  },
});
