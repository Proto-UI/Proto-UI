import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesLabel } from '@proto.ui/prototypes-base/slider/values-label/proto';

export default definePrototype({
  name: 'brutalist-slider-values-label',
  setup(def) {
    asSliderValuesLabel();
    def.rule({ when: () => true, style: tw('block w-full text-sm font-bold') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
