import { defineHook, tw, type State } from '@proto.ui/core';

export const useCarouselViewportPaint = defineHook<{}, {}, {}, State<boolean>>({
  name: 'duostrap-carousel-viewport-paint',
  setup(def, focusVisible) {
    def.feedback.style.use(tw('relative w-full min-w-0 min-h-0 overflow-hidden'));
    def.rule({
      when: (w) => w.state(focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
  },
});

export const useCarouselSlidePaint = defineHook<{}, {}, {}, State<boolean>>({
  name: 'duostrap-carousel-slide-paint',
  setup(def, current) {
    def.feedback.style.use(tw('relative min-w-0 shrink-0 grow-0'));
    def.rule({
      when: (w) => w.state(current).eq(true),
      intent: (i) => i.feedback.style.use(tw('block')),
    });
  },
});
