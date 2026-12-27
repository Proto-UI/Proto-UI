import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderTrack } from '@proto.ui/prototypes-base/slider/track/proto';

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
  name: 'duostrap-slider-track',
  setup(def) {
    const { orientation, disabled } = asSliderTrack();
    def.rule({
      when: () => true,
      style: tw(
        'relative block touch-none select-none rounded-[4px] bg-[linear-gradient(#f5f5f5,#f9f9f9)] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-[20px] w-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full min-h-[160px] w-[20px]'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-65'),
    });
    return (r) => r.slot();
  },
});
