import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderLabel } from '@proto.ui/prototypes-base/slider/label/proto';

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
  name: 'brutalist-slider-label',
  setup(def) {
    asSliderLabel();
    def.rule({ when: () => true, style: tw('block w-full text-sm font-bold') });
    return (r) => r.slot();
  },
});
