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
import {
  carouselRoot as carouselRootProto,
  carouselSlide as carouselSlideProto,
  carouselViewport as carouselViewportProto,
} from './carousel.proto';
import previousProto from './previous.proto';
import nextProto from './next.proto';

export const carouselRoot: Prototype<CarouselRootProps, CarouselRootExposes> =
  carouselRootProto as unknown as Prototype<CarouselRootProps, CarouselRootExposes>;
export { carouselRoot as duostrapCarouselRoot };
export const carouselViewport: Prototype<CarouselViewportProps, CarouselViewportExposes> =
  carouselViewportProto as unknown as Prototype<CarouselViewportProps, CarouselViewportExposes>;
export { carouselViewport as duostrapCarouselViewport };
export const carouselSlide: Prototype<CarouselSlideProps, CarouselSlideExposes> =
  carouselSlideProto as unknown as Prototype<CarouselSlideProps, CarouselSlideExposes>;
export { carouselSlide as duostrapCarouselSlide };

export const carouselPrevious: Prototype<CarouselPreviousProps, CarouselPreviousExposes> =
  previousProto as unknown as Prototype<CarouselPreviousProps, CarouselPreviousExposes>;
export { carouselPrevious as duostrapCarouselPrevious };
export const carouselNext: Prototype<CarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<CarouselNextProps, CarouselNextExposes>;
export { carouselNext as duostrapCarouselNext };
export type * from '@proto.ui/prototypes-base/carousel';
