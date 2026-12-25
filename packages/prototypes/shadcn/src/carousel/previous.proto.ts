import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupCarouselNavigationPaint04 } from './visual';

const carouselPrevious = definePrototype({
  name: 'shadcn-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupCarouselNavigationPaint04(def, behavior, 'previous');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselPrevious, carouselPrevious as shadcnCarouselPrevious };
export default carouselPrevious;
