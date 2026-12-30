import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesTrack,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import { useSliderValuesTrackPaint } from './values-paint';

export default definePrototype({
  name: 'duostrap-slider-values-track',
  setup() {
    const inherited = asSliderValuesTrack();
    const state = inherited.stateHandles!;
    useSliderValuesTrackPaint({ orientation: state.orientation, disabled: state.disabled });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
