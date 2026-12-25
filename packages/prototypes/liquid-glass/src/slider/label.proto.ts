import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider/label/proto';
import { LABEL } from './knob-tokens';

export default definePrototype({
  name: 'liquid-glass-slider-label',
  setup(def) {
    asSliderLabel();
    def.rule({ when: () => true, style: tw(LABEL) });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
