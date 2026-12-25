import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupBrutalistCarouselNavigation04 } from './navigation-04';

const carouselPrevious = definePrototype({
  name: 'brutalist-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupBrutalistCarouselNavigation04(def, behavior, 'previous');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselPrevious, carouselPrevious as brutalistCarouselPrevious };
export default carouselPrevious;
