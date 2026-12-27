import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype } from '@proto.ui/core';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { setupSliderThumbVisual } from './thumb-visual';
export default definePrototype<SliderPartProps, SliderFieldThumbExposes>({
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
  name: 'duostrap-slider-field-thumb',
  setup(def) {
    const inherited = asSliderFieldThumb();
    const binding = inherited.getAsHookHandle!('as-field-control');
    if (!binding) throw new Error('[duostrap-slider-field-thumb] Base Field binding required.');
    setupSliderThumbVisual(def, inherited.stateHandles!, binding.state.invalid);
    return inherited.render;
  },
});
