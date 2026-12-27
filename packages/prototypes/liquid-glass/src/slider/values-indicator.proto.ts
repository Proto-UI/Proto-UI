import { definePrototype, tw } from '@proto.ui/core';
import {
  asSliderValuesIndicator,
  type SliderValuesPartProps,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';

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
  name: 'liquid-glass-slider-values-indicator',
  setup(def) {
    const inherited = asSliderValuesIndicator();
    const state = inherited.stateHandles!;
    def.feedback.style.use(
      tw(
        'pointer-events-none absolute box-border left-[calc(var(--pui-start-percentage)*1%)] top-0 h-full w-[calc(var(--pui-extent)*1%)] rounded-full border border-transparent bg-primary'
      )
    );
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'left-0 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] h-[calc(var(--pui-extent)*1%)] w-full'
          )
        ),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]')),
    });
    // From the lowest value the fill starts at the end of the rail, not where
    // the knob's travel starts.
    def.rule({
      when: (w) =>
        w.all(w.state(state.startPercentage).eq(0), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(tw('left-[-18.5px] w-[calc(var(--pui-extent)*1%_+_18.5px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.startPercentage).eq(0), w.state(state.orientation).eq('vertical')),
      intent: (i) =>
        i.feedback.style.use(tw('bottom-[-18.5px] h-[calc(var(--pui-extent)*1%_+_18.5px)]')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.startPercentage).eq(0),
          w.state(state.direction).eq('rtl'),
          w.state(state.orientation).eq('horizontal')
        ),
      intent: (i) => i.feedback.style.use(tw('left-auto right-[-18.5px]')),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-50')),
    });
    return inherited.render;
  },
});
