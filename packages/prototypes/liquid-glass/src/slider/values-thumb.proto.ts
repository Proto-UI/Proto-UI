import { definePrototype } from '@proto.ui/core';
import {
  asSliderValuesThumb,
  type SliderValuesPartProps,
  type SliderValuesThumbExposes,
} from '@proto.ui/prototypes-base/slider';
import { setupKnob } from './knob';

export type LiquidGlassSliderValuesThumbProps = SliderValuesPartProps & {
  /** `opaque` keeps the knob white while it is held. */
  material?: 'auto' | 'opaque';
};

export default definePrototype<LiquidGlassSliderValuesThumbProps, SliderValuesThumbExposes>({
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
  name: 'liquid-glass-slider-values-thumb',
  setup(def) {
    const inherited = asSliderValuesThumb();
    const state = inherited.stateHandles!;
    setupKnob(def, state, state.dragging, 'values');
    return inherited.render;
  },
});
