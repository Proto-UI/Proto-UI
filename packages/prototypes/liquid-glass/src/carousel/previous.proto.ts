import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupLiquidGlassCarouselNavigation04 } from './navigation-04';

const carouselPrevious = definePrototype({
  name: 'liquid-glass-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupLiquidGlassCarouselNavigation04(def, behavior, 'previous');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { carouselPrevious, carouselPrevious as liquidGlassCarouselPrevious };
export default carouselPrevious;
