import { definePrototype, tw } from '@proto.ui/core';
import { asScrollSurface } from '@proto.ui/hooks';
import {
  asCarouselViewport,
  type CarouselViewportExposes,
} from '@proto.ui/prototypes-base/carousel';
import { setupShadcnStyleSelection } from '../style-scope';
import type { ShadcnCarouselViewportProps } from './types';

export default definePrototype<ShadcnCarouselViewportProps, CarouselViewportExposes>({
  name: 'shadcn-carousel-viewport',
  modules: asCarouselViewport.modules,
  setup(def) {
    const inherited = asCarouselViewport();
    setupShadcnStyleSelection(def, 'new-york-v4');
    // Keep the host's native scrolling/input engine without system scrollbar chrome.
    // Carousel navigation is authored separately; this does not add Scrollbar/Thumb parts.
    asScrollSurface().configure({ projection: 'composed' });
    def.feedback.style.use(tw('min-w-0 min-h-0 overflow-hidden'));
    def.rule({
      when: (w) => w.state(inherited.stateHandles!.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
    // Base owns the continuous Scroll surface, Axis Input and snap policy.
    // This family only projects appearance; it does not install Embla.
    return inherited.render;
  },
});
