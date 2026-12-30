import type { SliderFieldThumbExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider';
import { useSliderThumbVisual } from './thumb-visual';
export default definePrototype({
  name: 'duostrap-slider-field-thumb',
  setup() {
    const inherited = asSliderFieldThumb();
    const binding = inherited.getAsHookHandle!('as-field-control');
    if (!binding)
      throw new Error('[duostrap-slider-field-thumb] Base Field binding required.');
    useSliderThumbVisual({ state: inherited.stateHandles!, invalid: binding.state.invalid });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderPartProps, SliderFieldThumbExposes>;
