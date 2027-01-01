import type { Prototype } from '@proto.ui/core';
import type {
  CarouselNextExposes,
  CarouselNextProps,
  CarouselPreviousExposes,
  CarouselPreviousProps,
  CarouselRootExposes,
  CarouselSlideExposes,
  CarouselViewportExposes,
} from '@proto.ui/prototypes-base/carousel';
import rootProto from './root.proto';
import slideProto from './slide.proto';
import viewportProto from './viewport.proto';
import type {
  ShadcnCarouselRootProps,
  ShadcnCarouselSlideProps,
  ShadcnCarouselViewportProps,
} from './types';
import previousProto from './previous.proto';
import nextProto from './next.proto';
import type { ShadcnCarouselNavigationProps } from './visual';

export type * from '@proto.ui/prototypes-base/carousel';
export type * from './types';
export type {
  ShadcnCarouselNavigationProps,
  ShadcnCarouselNavigationSize,
  ShadcnCarouselNavigationVariant,
} from './visual';
export type ShadcnCarouselPreviousProps = CarouselPreviousProps & ShadcnCarouselNavigationProps;
export type ShadcnCarouselNextProps = CarouselNextProps & ShadcnCarouselNavigationProps;

export const carouselPrevious: Prototype<ShadcnCarouselPreviousProps, CarouselPreviousExposes> =
  previousProto as unknown as Prototype<ShadcnCarouselPreviousProps, CarouselPreviousExposes>;
export { carouselPrevious as shadcnCarouselPrevious };
export const carouselNext: Prototype<ShadcnCarouselNextProps, CarouselNextExposes> =
  nextProto as unknown as Prototype<ShadcnCarouselNextProps, CarouselNextExposes>;
export { carouselNext as shadcnCarouselNext };
export const carouselRoot = rootProto as unknown as Prototype<
  ShadcnCarouselRootProps,
  CarouselRootExposes
>;
export { carouselRoot as shadcnCarouselRoot };
export const carouselSlide = slideProto as unknown as Prototype<
  ShadcnCarouselSlideProps,
  CarouselSlideExposes
>;
export { carouselSlide as shadcnCarouselSlide };
export const carouselViewport = viewportProto as unknown as Prototype<
  ShadcnCarouselViewportProps,
  CarouselViewportExposes
>;
export { carouselViewport as shadcnCarouselViewport };
