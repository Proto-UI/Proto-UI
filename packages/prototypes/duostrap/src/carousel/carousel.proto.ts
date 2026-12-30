import type {
  CarouselRootProps,
  CarouselRootExposes,
  CarouselViewportProps,
  CarouselViewportExposes,
  CarouselSlideProps,
  CarouselSlideExposes,
} from '@proto.ui/prototypes-base/carousel';
import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asCarouselRoot,
  asCarouselViewport,
  asCarouselSlide,
} from '@proto.ui/prototypes-base/carousel';
import { useCarouselViewportPaint, useCarouselSlidePaint } from './paint';
export type * from '@proto.ui/prototypes-base/carousel';

// twbs/bootstrap@b4c4072 less/carousel.less. Base owns the index, input,
// availability, continuous equal-slide scrolling and committed snapping. The
// upstream 600ms outgoing/incoming left choreography is a different motion
// profile and is not reproduced by an extra index owner or a timer here.
export const carouselRoot = definePrototype({
  name: 'duostrap-carousel-root',
  setup(def) {
    asCarouselRoot();
    def.rule({
      when: () => true,
      style: tw(
        'relative min-w-0 max-w-full mb-[20px] font-sans text-[14px] leading-[20px] text-foreground'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CarouselRootProps, CarouselRootExposes>;
export { carouselRoot as duostrapCarouselRoot };

export const carouselViewport = definePrototype({
  name: 'duostrap-carousel-viewport',
  setup() {
    const behavior = asCarouselViewport();
    useCarouselViewportPaint(behavior.stateHandles!.focusVisible);
    return (r) => r.slot();
  },
}) as unknown as Prototype<CarouselViewportProps, CarouselViewportExposes>;
export { carouselViewport as duostrapCarouselViewport };

export const carouselSlide = definePrototype({
  name: 'duostrap-carousel-slide',
  setup() {
    const behavior = asCarouselSlide();
    useCarouselSlidePaint(behavior.stateHandles!.current);
    return (r) => r.slot();
  },
}) as unknown as Prototype<CarouselSlideProps, CarouselSlideExposes>;
export { carouselSlide as duostrapCarouselSlide };
