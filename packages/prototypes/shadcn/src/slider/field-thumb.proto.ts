import { definePrototype } from '@proto.ui/core/authoring';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider/field-thumb/proto';
import { setupScalarThumb } from './paint';

export default definePrototype({
  name: 'shadcn-slider-field-thumb',
  setup(def) {
    const paint = setupScalarThumb(def, asSliderFieldThumb());
    return (r) => r.el('div', {}, [r.decoration(paint), r.slot()]);
  },
});
