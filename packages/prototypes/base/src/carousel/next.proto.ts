import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectCarouselNavigationCapture,
  setupCarouselNavigation,
  type CarouselNavigationHookResult,
} from './navigation-setup';

export type { CarouselNavigationHookResult } from './navigation-setup';
export { CAROUSEL_CONTEXT } from './authoring';
export type { CarouselContext } from './authoring';

export const asCarouselNext: AsHook<CarouselNavigationHookResult> = defineAsHook({
  name: 'as-carousel-next',
  setup(def) {
    return setupCarouselNavigation(def, 1);
  },
  projectHandle: projectCarouselNavigationCapture,
});

const carouselNext = definePrototype({
  name: 'base-carousel-next',
  setup() {
    asCarouselNext();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default carouselNext;
