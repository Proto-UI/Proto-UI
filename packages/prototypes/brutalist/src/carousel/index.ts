import type { Prototype } from '@proto.ui/core';
import type {
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
} from '@proto.ui/prototypes-base/carousel';
import previousProto from './previous.proto';
import nextProto from './next.proto';

export * from './carousel.proto';

export const carouselPrevious: Prototype<CarouselPreviousProps, CarouselPreviousExposes> =
  previousProto as unknown as Prototype<CarouselPreviousProps, CarouselPreviousExposes>;
export { carouselPrevious as brutalistCarouselPrevious };
export const carouselNext: Prototype<CarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<CarouselNextProps, CarouselNextExposes>;
export { carouselNext as brutalistCarouselNext };
