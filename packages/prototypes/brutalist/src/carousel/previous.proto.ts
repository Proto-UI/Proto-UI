import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselPrevious } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { setupBrutalistCarouselNavigation04 } from './navigation-04';

const carouselPrevious = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'brutalist-carousel-previous',
  setup(def) {
    const behavior = asCarouselPrevious();
    setupBrutalistCarouselNavigation04(def, behavior, 'previous');
    return (r) => r.slot();
  },
});

export { carouselPrevious, carouselPrevious as brutalistCarouselPrevious };
export default carouselPrevious;
