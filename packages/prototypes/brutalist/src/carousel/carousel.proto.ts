import { BRUTALIST_FOCUS_TOKENS } from '../style';
import type {
  CarouselRootProps,
  CarouselRootExposes,
  CarouselViewportProps,
  CarouselViewportExposes,
  CarouselSlideProps,
  CarouselSlideExposes,
} from '@proto.ui/prototypes-base/carousel';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { CAROUSEL_CONTEXT } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { baseState, type Prototype } from '../transition/base-bridge';
import {
  asCarouselRoot,
  asCarouselViewport,
  asCarouselSlide,
} from '@proto.ui/prototypes-base/carousel';
export type * from '@proto.ui/prototypes-base/carousel';

export const carouselRoot = definePrototype({
  name: 'brutalist-carousel-root',
  setup(def) {
    asCarouselRoot();
    def.rule({
      when: () => true,
      style: tw('relative min-w-0 max-w-full font-sans font-medium text-foreground'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CarouselRootProps, CarouselRootExposes>;
export { carouselRoot as brutalistCarouselRoot };

export const carouselViewport = definePrototype({
  name: 'brutalist-carousel-viewport',
  setup(def) {
    const state = asCarouselViewport().stateHandles!;
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    def.rule({
      when: () => true,
      style: tw(
        'relative min-w-0 min-h-0 max-w-full overflow-hidden rounded-base font-sans font-medium text-foreground'
      ),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<CarouselViewportProps, CarouselViewportExposes>;
export { carouselViewport as brutalistCarouselViewport };

export const carouselSlide = definePrototype({
  name: 'brutalist-carousel-slide',
  setup(def) {
    asCarouselSlide();
    const carousel = def.context.consume(CAROUSEL_CONTEXT);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full shrink-0 grow-0 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (w) => w.get(carousel).orientation === 'horizontal',
      style: tw('px-2'),
    });
    def.rule({
      when: (w) => w.get(carousel).orientation === 'vertical',
      style: tw('py-2'),
    });
    return (r) => r.slot();
  },
}) as Prototype<CarouselSlideProps, CarouselSlideExposes>;
export { carouselSlide as brutalistCarouselSlide };
