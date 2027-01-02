import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesLabel } from '@proto.ui/prototypes-base/slider/values-label/proto';

export default definePrototype({
  name: 'shadcn-slider-values-label',
  setup(def) {
    asSliderValuesLabel();
    // Proto label extension: upstream Slider's recipe has no rendered Label.
    def.rule({ when: () => true, style: tw('block w-full text-sm font-medium') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
