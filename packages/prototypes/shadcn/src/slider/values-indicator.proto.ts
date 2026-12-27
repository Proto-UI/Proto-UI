import { definePrototype, tw } from '@proto.ui/core';
import type { ShadcnStyleId } from '../style-scope';
import {
  asSliderValuesIndicator,
  type SliderValuesPartExposes,
} from '@proto.ui/prototypes-base/slider';
import {
  setupSliderValuesStyle,
  VALUES_RANGE,
  type ShadcnSliderValuesPartProps,
} from './values-visual';

export default definePrototype<ShadcnSliderValuesPartProps, SliderValuesPartExposes>({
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
  name: 'shadcn-slider-values-indicator',
  setup(def) {
    const inherited = asSliderValuesIndicator();
    const state = inherited.stateHandles!;
    const style = setupSliderValuesStyle(def);
    def.feedback.style.use(
      tw('pointer-events-none absolute -translate-y-1/2 bg-primary select-none')
    );
    def.rule({
      when: (w) => w.state(state.orientation).eq('horizontal'),
      intent: (i) => i.feedback.style.use(tw('top-1/2')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('ltr'), w.state(state.orientation).eq('horizontal')),
      intent: (i) => i.feedback.style.use(tw('left-[calc(var(--pui-start-percentage)*1%)]')),
    });
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'left-1/2 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] -translate-x-1/2 translate-y-0'
          )
        ),
    });
    for (const [id, recipe] of Object.entries(VALUES_RANGE) as [
      ShadcnStyleId,
      (typeof VALUES_RANGE)[ShadcnStyleId],
    ][]) {
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.state(state.orientation).eq('horizontal')),
        intent: (i) => i.feedback.style.use(recipe.horizontal),
      });
      def.rule({
        when: (w) => w.all(w.state(style).eq(id), w.state(state.orientation).eq('vertical')),
        intent: (i) => i.feedback.style.use(recipe.vertical),
      });
    }
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]')),
    });
    return inherited.render;
  },
});
