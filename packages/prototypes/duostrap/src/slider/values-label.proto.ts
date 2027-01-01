import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesLabel } from '@proto.ui/prototypes-base/slider/values-label/proto';

export default definePrototype({
  name: 'duostrap-slider-values-label',
  setup(def) {
    asSliderValuesLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full mb-[5px] text-[14px] leading-[20px] font-normal'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
