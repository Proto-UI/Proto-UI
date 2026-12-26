import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';
import { VALUE } from './knob-tokens';

export default definePrototype({
  name: 'liquid-glass-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    def.rule({ when: () => true, style: tw(VALUE) });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
