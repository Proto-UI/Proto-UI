import type { Prototype } from '@proto.ui/core';
import type {
  CarouselNextExposes,
  CarouselPreviousExposes,
} from '@proto.ui/prototypes-base/carousel';
import previousProto from './previous.proto';
import nextProto from './next.proto';
import type {
  LiquidGlassCarouselNextProps,
  LiquidGlassCarouselPreviousProps,
} from './navigation-04';

export * from './carousel.proto';
export type {
  LiquidGlassCarouselNavigationProps,
  LiquidGlassCarouselNextProps,
  LiquidGlassCarouselPreviousProps,
} from './navigation-04';

export const carouselPrevious: Prototype<
  LiquidGlassCarouselPreviousProps,
  CarouselPreviousExposes
> = previousProto as unknown as Prototype<
  LiquidGlassCarouselPreviousProps,
  CarouselPreviousExposes
>;
export const carouselNext: Prototype<LiquidGlassCarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<LiquidGlassCarouselNextProps, CarouselNextExposes>;
export {
  carouselPrevious as liquidGlassCarouselPrevious,
  carouselNext as liquidGlassCarouselNext,
};
