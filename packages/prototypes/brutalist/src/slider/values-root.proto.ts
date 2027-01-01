import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesRoot } from '@proto.ui/prototypes-base/slider/values-root/proto';

export default definePrototype({
  name: 'brutalist-slider-values-root',
  setup(def) {
    const { orientation } = asSliderValuesRoot();
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 items-center gap-3 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('w-full flex-wrap'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap min-h-40'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
