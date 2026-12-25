import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupLiquidGlassCarouselNavigation04 } from './navigation-04';

const carouselNext = definePrototype({
  name: 'liquid-glass-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupLiquidGlassCarouselNavigation04(def, behavior, 'next');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselNext, carouselNext as liquidGlassCarouselNext };
export default carouselNext;
