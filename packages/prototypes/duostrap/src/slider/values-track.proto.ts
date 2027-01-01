import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesTrack } from '@proto.ui/prototypes-base/slider/values-track/proto';

export default definePrototype({
  name: 'duostrap-slider-values-track',
  setup(def) {
    const { orientation, disabled } = asSliderValuesTrack();
    def.rule({
      when: () => true,
      style: tw(
        'relative block h-[20px] w-full touch-none select-none rounded-[4px] bg-[linear-gradient(#f5f5f5,#f9f9f9)] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-[200px] w-[20px]'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-65') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
