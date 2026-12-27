import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import {
  projectCarouselNavigationCapture,
  setupCarouselNavigation,
  type CarouselNavigationHookResult,
} from './navigation-setup';

export type { CarouselNavigationHookResult } from './navigation-setup';
export { CAROUSEL_CONTEXT } from './authoring';
export type { CarouselContext } from './authoring';

export const asCarouselPrevious: AsHook<CarouselNavigationHookResult> = defineAsHook({
  name: 'as-carousel-previous',
  setup(def) {
    return setupCarouselNavigation(def, -1);
  },
  projectHandle: projectCarouselNavigationCapture,
});

const carouselPrevious = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-carousel-previous',
  setup() {
    asCarouselPrevious();
    return (r) => r.slot();
  },
});

export default carouselPrevious;
