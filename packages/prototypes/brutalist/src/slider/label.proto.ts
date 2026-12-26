import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider/label/proto';

export default definePrototype({
  name: 'brutalist-slider-label',
  setup(def) {
    asSliderLabel();
    def.rule({ when: () => true, style: tw('block w-full text-sm font-bold') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
