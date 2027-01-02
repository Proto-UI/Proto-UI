import { definePrototype } from '@proto.ui/core/authoring';
import { asSliderThumb } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { setupScalarThumb } from './paint';

export default definePrototype({
  name: 'shadcn-slider-thumb',
  setup(def) {
    const paint = setupScalarThumb(def, asSliderThumb());
    return (r) => r.el('div', {}, [r.decoration(paint), r.slot()]);
  },
});
