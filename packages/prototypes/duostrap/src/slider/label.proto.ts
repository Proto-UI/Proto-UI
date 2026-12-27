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
  name: 'duostrap-slider-label',
  setup(def) {
    asSliderLabel();
    def.rule({
      when: () => true,
      style: tw('block w-full mb-[5px] text-[14px] font-normal leading-[20px]'),
    });
    return (r) => r.slot();
  },
});
