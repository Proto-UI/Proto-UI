import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesIndicator,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import { useSliderValuesIndicatorPaint } from './values-paint';

export default definePrototype({
  name: 'duostrap-slider-values-indicator',
  setup() {
    const inherited = asSliderValuesIndicator();
    const state = inherited.stateHandles!;
    useSliderValuesIndicatorPaint({
      orientation: state.orientation,
      direction: state.direction,
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
