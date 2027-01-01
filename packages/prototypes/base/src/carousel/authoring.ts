import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const CAROUSEL_FAMILY = createAnatomyFamily('base-carousel', {
  roles: {
    root: {
      actions: {
        requestIndex: ['number'],
        /** The place that the Viewport came to rest at. The Root answers in the context. */
        __settle: ['number'],
        /** The share of the Slides that shows, 0 when it is not known, and where the Viewport is. */
        __see: ['number', 'number'],
      },
    },
    viewport: {},
    slide: {},
    previous: {},
    next: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    viewport: { min: 1, max: 1 },
    slide: { min: 0, max: '*' },
    previous: { min: 0, max: 1 },
    next: { min: 0, max: 1 },
  },
});

export type CarouselFamily = typeof CAROUSEL_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type CarouselContext = {
  index: number;
  count: number;
  loop: boolean;
  disabled: boolean;
  orientation: 'horizontal' | 'vertical';
  direction: 'ltr' | 'rtl';
  slidesPerView: number;
  minSlideSize: number;
  visibleSlides: number;
  maxIndex: number;
  /** The share of the Slides that shows. 0 until the Viewport has measured it. */
  viewportRatio: number;
  /** Where the Viewport is, from 0 to 1. */
  position: number;
  /** Counts the answers to a Viewport that came to rest. */
  settled: number;
};

export const CAROUSEL_CONTEXT = createContextKey<CarouselContext>('base-carousel');
