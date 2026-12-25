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

export type CarouselFamily =
  typeof CAROUSEL_FAMILY extends AnatomyFamily<infer R> ? R : never;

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
  viewportRatio: number;
  position: number;
  dragging: boolean;
};

export const CAROUSEL_CONTEXT = createContextKey<CarouselContext>('base-carousel');

/**
 * Carousel Root and Viewport still publish through the 0.3 context module.
 * Plain record payloads are readable by both 0.3 readers and 0.4 consumers.
 */
export type CarouselContextPatch = {
  index?: number;
  count?: number;
  loop?: boolean;
  disabled?: boolean;
  orientation?: 'horizontal' | 'vertical';
  direction?: 'ltr' | 'rtl';
  slidesPerView?: number;
  minSlideSize?: number;
  visibleSlides?: number;
  maxIndex?: number;
  viewportRatio?: number;
  position?: number;
  dragging?: boolean;
};

export function carouselContextPayload(
  current: CarouselContext,
  patch: CarouselContextPatch = {}
): CarouselContext {
  const next: CarouselContext = {
    index: current.index,
    count: current.count,
    loop: current.loop,
    disabled: current.disabled,
    orientation: current.orientation,
    direction: current.direction,
    slidesPerView: current.slidesPerView,
    minSlideSize: current.minSlideSize,
    visibleSlides: current.visibleSlides,
    maxIndex: current.maxIndex,
    viewportRatio: current.viewportRatio,
    position: current.position,
    dragging: current.dragging,
    ...patch,
  };
  return next;
}
