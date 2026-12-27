import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';
import { VALUE } from './knob-tokens';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    def.rule({ when: () => true, style: tw(VALUE) });
    return (r) => r.get(valueText);
  },
});
