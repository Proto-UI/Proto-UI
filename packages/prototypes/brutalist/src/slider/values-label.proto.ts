import type { Prototype } from '../transition/base-bridge';
import type { SliderValuesPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderValuesPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesLabel } from '@proto.ui/prototypes-base/slider';
export default definePrototype({
  name: 'brutalist-slider-values-label',
  setup(def) {
    asSliderValuesLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full text-sm font-bold'),
    });
    return (r) => r.slot();
  },
}) as Prototype<SliderValuesPartProps, SliderValuesPartExposes>;
