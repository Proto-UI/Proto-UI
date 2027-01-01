import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesTrack } from '@proto.ui/prototypes-base/slider/values-track/proto';

export default definePrototype({
  name: 'brutalist-slider-values-track',
  setup(def) {
    const { orientation, disabled } = asSliderValuesTrack();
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
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
