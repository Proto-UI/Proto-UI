import { definePrototype, tw } from '@proto.ui/core';
import {
  asSliderValuesTrack,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import { RAIL, RAIL_VERTICAL, TRACK, TRACK_VERTICAL } from './knob';

export default definePrototype<SliderValuesPartProps, SliderValuesPartExposes>({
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
  name: 'liquid-glass-slider-values-track',
  setup(def) {
    const inherited = asSliderValuesTrack();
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
