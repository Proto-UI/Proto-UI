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
  name: 'brutalist-slider-track',
  setup(def) {
    const { orientation, disabled } = asSliderTrack();
    def.rule({
      when: () => true,
      style: tw(
        'relative block touch-none select-none rounded-base border-2 border-black bg-secondary-background'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-4 w-full'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-48 w-4'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50'),
    });
    return (r) => r.slot();
  },
});
