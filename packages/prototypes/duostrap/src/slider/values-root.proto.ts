import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesRoot } from '@proto.ui/prototypes-base/slider/values-root/proto';

// Duostrap has no upstream multi-thumb Slider; these parts project its forms palette.
export default definePrototype({
  name: 'duostrap-slider-values-root',
  setup(def) {
    const { orientation } = asSliderValuesRoot();
    def.rule({
      when: () => true,
      style: tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[10px] text-foreground text-[14px] leading-[20px]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
