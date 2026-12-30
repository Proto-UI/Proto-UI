import { defineHook, tw, type State } from '@proto.ui/core';

type ValuesTrackPaintState = {
  orientation: State<string>;
  disabled: State<boolean>;
};

export const useSliderValuesTrackPaint = defineHook<{}, {}, {}, ValuesTrackPaintState>({
  name: 'duostrap-slider-values-track-paint',
  setup(def, state) {
    // Structural rail matching Duostrap recessed progress track vocabulary.
    def.feedback.style.use(
      tw(
        'relative block h-[20px] w-full touch-none select-none rounded-[4px] bg-[linear-gradient(#f5f5f5,#f9f9f9)] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)]'
      )
    );
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) => i.feedback.style.use(tw('h-[200px] w-[20px]')),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) => i.feedback.style.use(tw('opacity-65')),
    });
  },
});

type ValuesThumbPaintState = {
  base: string;
  hovered: State<boolean>;
  dragging: State<boolean>;
  focusVisible: State<boolean>;
  disabled: State<boolean>;
  orientation: State<string>;
  direction: State<string>;
};

export const useSliderValuesThumbPaint = defineHook<{}, {}, {}, ValuesThumbPaintState>({
  name: 'duostrap-slider-values-thumb-paint',
  setup(def, state) {
    // Bounded extension, not an upstream range-input recipe: .btn's 4px
    // corners, neutral border/fill and inset-light/drop shadow vocabulary.
    def.feedback.style.use(tw(state.base));
    def.rule({
      when: (w) =>
        w.all(w.state(state.hovered).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.dragging).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('ring-2 ring-ring ring-offset-2 forced-colors-focus-outline')),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw('bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 cursor-not-allowed shadow-none')
        ),
    });
    def.rule({
      when: (w) => w.state(state.orientation).eq('vertical'),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-1/2 top-auto bottom-[calc(var(--pui-percentage)*1%)] translate-y-1/2')
        ),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.direction).eq('rtl'), w.state(state.orientation).eq('horizontal')),
      intent: (i) =>
        i.feedback.style.use(
          tw('left-auto right-[calc(var(--pui-percentage)*1%)] translate-x-1/2')
        ),
    });
  },
});

type ValuesIndicatorPaintState = {
  orientation: State<string>;
  direction: State<string>;
};

export const useSliderValuesIndicatorPaint = defineHook<{}, {}, {}, ValuesIndicatorPaintState>({
  name: 'duostrap-slider-values-indicator-paint',
  setup(def, state) {
    def.feedback.style.use(
      tw(
        'pointer-events-none absolute left-[calc(var(--pui-start-percentage)*1%)] top-0 h-full w-[calc(var(--pui-extent)*1%)] rounded-[4px] bg-[linear-gradient(#149bdf,#0480be)] shadow-[inset_0_-1px_0_rgb(0_0_0/15%)]'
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
  },
});
