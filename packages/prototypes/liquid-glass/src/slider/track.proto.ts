import type { SliderPartExposes } from '@proto.ui/prototypes-base/slider';
import type { SliderPartProps } from '@proto.ui/prototypes-base/slider';
import { definePrototype, tw } from '@proto.ui/core';
import { asSliderTrack } from '@proto.ui/prototypes-base/slider';
import { RAIL, RAIL_VERTICAL, TRACK, TRACK_VERTICAL } from './knob';

export default definePrototype<SliderPartProps, SliderPartExposes>({
  name: 'liquid-glass-slider-track',
  setup(def) {
    const inherited = asSliderTrack();
    const orientation = inherited.stateHandles!.orientation;
    def.feedback.style.use(tw(TRACK));
    def.rule({
      when: (w) => w.state(orientation).eq('vertical'),
      intent: (i) => i.feedback.style.use(tw(TRACK_VERTICAL)),
    });
    const rail = def.feedback.style.declareDecoration();
    def.feedback.style.to(rail).use(tw(RAIL));
    def.rule({
      when: (w) => w.state(orientation).eq('vertical'),
      intent: (i) => i.feedback.style.to(rail).use(tw(RAIL_VERTICAL)),
    });
    return (r) => {
      const content = inherited.render!(r);
      return [r.decoration(rail), ...(Array.isArray(content) ? content : [content])];
    };
  },
});
