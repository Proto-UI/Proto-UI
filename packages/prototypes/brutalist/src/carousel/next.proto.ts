import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupBrutalistCarouselNavigation04 } from './navigation-04';

const carouselNext = definePrototype({
  name: 'brutalist-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupBrutalistCarouselNavigation04(def, behavior, 'next');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselNext, carouselNext as brutalistCarouselNext };
export default carouselNext;
