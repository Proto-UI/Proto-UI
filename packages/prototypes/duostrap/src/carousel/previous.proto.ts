import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupDuostrapCarouselNavigation04 } from './navigation-04';

const carouselPrevious = definePrototype({
  name: 'duostrap-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupDuostrapCarouselNavigation04(def, behavior, 'previous');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselPrevious, carouselPrevious as duostrapCarouselPrevious };
export default carouselPrevious;
