import type { Prototype } from '@proto.ui/core';
import type {
  CarouselRootExposes,
  CarouselRootProps,
  CarouselSlideExposes,
  CarouselSlideProps,
  CarouselViewportExposes,
  CarouselViewportProps,
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
} from '@proto.ui/prototypes-base/carousel';
import previousProto from './previous.proto';
import nextProto from './next.proto';

import rootProto, {
  carouselSlide as slideProto,
  carouselViewport as viewportProto,
} from './carousel.proto';

export type * from './carousel.proto';
export const carouselRoot: Prototype<CarouselRootProps, CarouselRootExposes> =
  rootProto as Prototype<CarouselRootProps, CarouselRootExposes>;
export { carouselRoot as brutalistCarouselRoot };
export const carouselViewport: Prototype<CarouselViewportProps, CarouselViewportExposes> =
  viewportProto as unknown as Prototype<CarouselViewportProps, CarouselViewportExposes>;
export { carouselViewport as brutalistCarouselViewport };
export const carouselSlide: Prototype<CarouselSlideProps, CarouselSlideExposes> =
  slideProto as unknown as Prototype<CarouselSlideProps, CarouselSlideExposes>;
export { carouselSlide as brutalistCarouselSlide };

export const carouselPrevious: Prototype<CarouselPreviousProps, CarouselPreviousExposes> =
  previousProto as unknown as Prototype<CarouselPreviousProps, CarouselPreviousExposes>;
export { carouselPrevious as brutalistCarouselPrevious };
export const carouselNext: Prototype<CarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<CarouselNextProps, CarouselNextExposes>;
export { carouselNext as brutalistCarouselNext };
