import type { CarouselRootProps, CarouselSlideProps } from '@proto.ui/prototypes-base/carousel';
import type { ShadcnStyleProps } from '../style-scope/context';

export type ShadcnCarouselRootProps = CarouselRootProps & ShadcnStyleProps;
export type ShadcnCarouselViewportProps = ShadcnStyleProps;
export type ShadcnCarouselSlideProps = CarouselSlideProps & ShadcnStyleProps;
