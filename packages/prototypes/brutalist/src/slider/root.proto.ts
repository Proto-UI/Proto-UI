import type { SliderRootProps, SliderRootExposes } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core';
import { asSliderRoot } from '@proto.ui/prototypes-base/slider';
export default definePrototype<SliderRootProps, SliderRootExposes>({
  name: 'brutalist-slider-root',
  setup(def) {
    const inherited = asSliderRoot();
    def.feedback.style.use(
      tw('flex w-full min-w-0 items-center gap-3 font-sans font-medium text-foreground')
    );
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('flex-wrap')),
    });
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.orientation).eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('h-full w-auto flex-col flex-nowrap min-h-40')),
    });
    return inherited.render;
  },
});
