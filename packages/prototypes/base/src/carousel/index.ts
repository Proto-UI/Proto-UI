import type { AsHookCaller, Prototype } from '@proto.ui/core';
import carouselPreviousProto, {
  asCarouselPrevious as asCarouselPreviousProto,
} from './previous.proto';
import carouselNextProto, {
  asCarouselNext as asCarouselNextProto,
} from './next.proto';
import type {
  CarouselNavigationAsHookContract,
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
} from './types';

export * from './carousel.proto';

export const asCarouselPrevious: AsHookCaller<
  CarouselPreviousProps,
  CarouselPreviousExposes,
  CarouselNavigationAsHookContract
> = asCarouselPreviousProto as unknown as AsHookCaller<
  CarouselPreviousProps,
  CarouselPreviousExposes,
  CarouselNavigationAsHookContract
>;
export const carouselPrevious: Prototype<
  CarouselPreviousProps,
  CarouselPreviousExposes
> = carouselPreviousProto as unknown as Prototype<
  CarouselPreviousProps,
  CarouselPreviousExposes
>;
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
