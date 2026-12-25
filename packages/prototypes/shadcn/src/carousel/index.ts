import type { Prototype } from '@proto.ui/core';
import type {
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
} from '@proto.ui/prototypes-base/carousel';
import previousProto from './previous.proto';
import nextProto from './next.proto';
import type {
  ShadcnCarouselNavigationProps,
} from './visual';

export * from './carousel.proto';
export type {
  ShadcnCarouselNavigationProps,
  ShadcnCarouselNavigationSize,
  ShadcnCarouselNavigationVariant,
} from './visual';
export type ShadcnCarouselPreviousProps = CarouselPreviousProps & ShadcnCarouselNavigationProps;
export type ShadcnCarouselNextProps = CarouselNextProps & ShadcnCarouselNavigationProps;

export const carouselPrevious: Prototype<
  ShadcnCarouselPreviousProps,
  CarouselPreviousExposes
> = previousProto as unknown as Prototype<
  ShadcnCarouselPreviousProps,
  CarouselPreviousExposes
>;
export { carouselPrevious as shadcnCarouselPrevious };
export const carouselNext: Prototype<ShadcnCarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<ShadcnCarouselNextProps, CarouselNextExposes>;
export { carouselNext as shadcnCarouselNext };
