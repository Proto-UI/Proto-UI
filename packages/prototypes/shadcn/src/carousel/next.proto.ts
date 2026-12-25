import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupCarouselNavigationPaint04 } from './visual';

const carouselNext = definePrototype({
  name: 'shadcn-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupCarouselNavigationPaint04(def, behavior, 'next');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselNext, carouselNext as shadcnCarouselNext };
export default carouselNext;
