import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupDuostrapCarouselNavigation04 } from './navigation-04';

const carouselNext = definePrototype({
  name: 'duostrap-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupDuostrapCarouselNavigation04(def, behavior, 'next');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselNext, carouselNext as duostrapCarouselNext };
export default carouselNext;
