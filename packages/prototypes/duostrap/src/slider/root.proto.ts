import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderRoot } from '@proto.ui/prototypes-base/slider/root/proto';

export default definePrototype({
  name: 'duostrap-slider-root',
  setup(def) {
    asSliderRoot();
    // Proto extension: Duostrap had no Slider. Base owns every value,
    // input session and preview; only the historical visual vocabulary is used.
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[10px] text-foreground text-[14px] leading-[20px]'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
