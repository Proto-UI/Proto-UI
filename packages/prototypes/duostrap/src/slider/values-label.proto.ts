import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asSliderValuesLabel,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';

export default definePrototype({
  name: 'duostrap-slider-values-label',
  setup(def) {
    asSliderValuesLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full mb-[5px] text-[14px] leading-[20px] font-normal'),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
