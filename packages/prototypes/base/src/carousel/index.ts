import type { AsHookCaller, createContextKey, Prototype } from '@proto.ui/core';
import carouselPreviousProto, {
  asCarouselPrevious as asCarouselPreviousProto,
} from './previous.proto';
import carouselNextProto, { asCarouselNext as asCarouselNextProto } from './next.proto';
import carouselRootProto, { asCarouselRoot } from './root.proto';
import carouselViewportProto, { asCarouselViewport } from './viewport.proto';
import carouselSlideProto, { asCarouselSlide } from './slide.proto';
import { CAROUSEL_CONTEXT as AUTHORING_CAROUSEL_CONTEXT, type CarouselContext } from './authoring';
import type {
  CarouselNavigationAsHookContract,
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
  CarouselRootExposes,
  CarouselRootProps,
  CarouselSlideExposes,
  CarouselSlideProps,
  CarouselViewportExposes,
  CarouselViewportProps,
} from './types';

export type * from './types';
export * from './model';
export { CAROUSEL_FAMILY, type CarouselContext } from './authoring';
export const CAROUSEL_CONTEXT = AUTHORING_CAROUSEL_CONTEXT as unknown as ReturnType<
  typeof createContextKey<CarouselContext>
>;
export { asCarouselRoot, asCarouselViewport, asCarouselSlide };
export const carouselRoot: Prototype<CarouselRootProps, CarouselRootExposes> =
  carouselRootProto as Prototype<CarouselRootProps, CarouselRootExposes>;
export const carouselViewport: Prototype<CarouselViewportProps, CarouselViewportExposes> =
  carouselViewportProto as unknown as Prototype<CarouselViewportProps, CarouselViewportExposes>;
export const carouselSlide: Prototype<CarouselSlideProps, CarouselSlideExposes> =
  carouselSlideProto as Prototype<CarouselSlideProps, CarouselSlideExposes>;

export const asCarouselPrevious: AsHookCaller<
  CarouselPreviousProps,
  CarouselPreviousExposes,
  CarouselNavigationAsHookContract
> = asCarouselPreviousProto as unknown as AsHookCaller<
  CarouselPreviousProps,
  CarouselPreviousExposes,
  CarouselNavigationAsHookContract
>;
export const carouselPrevious: Prototype<CarouselPreviousProps, CarouselPreviousExposes> =
  carouselPreviousProto as unknown as Prototype<CarouselPreviousProps, CarouselPreviousExposes>;
export const asCarouselNext: AsHookCaller<
  CarouselNextProps,
  CarouselNextExposes,
  CarouselNavigationAsHookContract
> = asCarouselNextProto as unknown as AsHookCaller<
  CarouselNextProps,
  CarouselNextExposes,
  CarouselNavigationAsHookContract
>;
export const carouselNext: Prototype<CarouselNextProps, CarouselNextExposes> =
  carouselNextProto as unknown as Prototype<CarouselNextProps, CarouselNextExposes>;
