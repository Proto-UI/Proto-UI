import type {
  CarouselRootProps,
  CarouselRootExposes,
  CarouselViewportProps,
  CarouselViewportExposes,
  CarouselSlideProps,
  CarouselSlideExposes,
} from '@proto.ui/prototypes-base/carousel';
import { definePrototype, tw } from '@proto.ui/core';
import {
  asCarouselRoot,
  asCarouselViewport,
  asCarouselSlide,
} from '@proto.ui/prototypes-base/carousel';
export type * from '@proto.ui/prototypes-base/carousel';

// twbs/bootstrap@b4c4072 less/carousel.less. Base owns the index, input,
// availability, continuous equal-slide scrolling and committed snapping. The
// upstream 600ms outgoing/incoming left choreography is a different motion
// profile and is not reproduced by an extra index owner or a timer here.
export const carouselRoot = definePrototype<CarouselRootProps, CarouselRootExposes>({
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
  name: 'duostrap-carousel-root',
  modules: asCarouselRoot.modules,
  setup(def) {
    const behavior = asCarouselRoot();
    def.feedback.style.use(
      tw(
        'relative min-w-0 max-w-full mb-[20px] font-sans text-[14px] leading-[20px] text-foreground'
      )
    );
    return behavior.render;
  },
});
export { carouselRoot as duostrapCarouselRoot };

export const carouselViewport = definePrototype<CarouselViewportProps, CarouselViewportExposes>({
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
  name: 'duostrap-carousel-viewport',
  modules: asCarouselViewport.modules,
  setup(def) {
    const behavior = asCarouselViewport();
    def.feedback.style.use(tw('relative w-full min-w-0 min-h-0 overflow-hidden'));
    def.rule({
      when: (w) => w.state(behavior.stateHandles!.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
    return behavior.render;
  },
});
export { carouselViewport as duostrapCarouselViewport };

export const carouselSlide = definePrototype<CarouselSlideProps, CarouselSlideExposes>({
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
  name: 'duostrap-carousel-slide',
  modules: asCarouselSlide.modules,
  setup(def) {
    const behavior = asCarouselSlide();
    def.feedback.style.use(tw('relative min-w-0 shrink-0 grow-0'));
    def.rule({
      when: (w) => w.state(behavior.stateHandles!.current).eq(true),
      intent: (i) => i.feedback.style.use(tw('block')),
    });
    return behavior.render;
  },
});
export { carouselSlide as duostrapCarouselSlide };
