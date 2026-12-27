import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider/label/proto';
import { LABEL } from './knob-tokens';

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
  name: 'liquid-glass-slider-label',
  setup(def) {
    asSliderLabel();
    def.rule({ when: () => true, style: tw(LABEL) });
    return (r) => r.slot();
  },
});
