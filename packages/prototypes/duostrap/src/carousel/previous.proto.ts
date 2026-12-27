import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupDuostrapCarouselNavigation04 } from './navigation-04';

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
  name: 'duostrap-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupDuostrapCarouselNavigation04(def, behavior, 'previous');
    return (r) => r.slot();
  },
});

export { carouselPrevious, carouselPrevious as duostrapCarouselPrevious };
export default carouselPrevious;
