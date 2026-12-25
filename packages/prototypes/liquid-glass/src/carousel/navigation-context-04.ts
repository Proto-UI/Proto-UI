import type { DerivedHandle, Definition } from '@proto.ui/core/authoring';
import {
  CAROUSEL_CONTEXT,
} from '@proto.ui/prototypes-base/carousel/previous/proto';

/** Carousel axis and text direction derived from the shared 0.4/0.3 context payload. */
export function setupCarouselAxisDirection04(def: Definition): {
  axis: DerivedHandle<string>;
  direction: DerivedHandle<string>;
} {
  const context = def.context.consumeOptional(CAROUSEL_CONTEXT);
  const axis = def.derive<string>('carouselAxis04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.orientation : 'horizontal';
  });
  const direction = def.derive<string>('carouselDirection04', (read) => {
    const c = read.get(context);
    return c.kind === 'some' ? c.value.direction : 'ltr';
  });
  return { axis, direction };
}
