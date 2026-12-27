import { definePrototype, tw } from '@proto.ui/core';
import {
  asSliderValuesRoot,
  type SliderValuesRootProps,
  type SliderValuesRootExposes,
} from '@proto.ui/prototypes-base/slider';

// Duostrap has no multi-thumb Slider. This is a Proto extension using
// its forms/buttons palette, 14px/20px type and 4px corner vocabulary.
export default definePrototype<SliderValuesRootProps, SliderValuesRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'duostrap-slider-values-root',
  setup(def) {
    const inherited = asSliderValuesRoot();
    def.feedback.style.use(
      tw(
        'flex w-full min-w-0 flex-wrap items-center gap-[10px] text-foreground text-[14px] leading-[20px]'
      )
    );
    def.rule({
      when: (w) => w.prop('orientation').eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('h-full w-auto flex-col flex-nowrap')),
    });
    return inherited.render;
  },
});
