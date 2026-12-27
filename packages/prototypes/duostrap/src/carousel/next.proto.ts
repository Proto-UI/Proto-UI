import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupDuostrapCarouselNavigation04 } from './navigation-04';

const carouselNext = definePrototype({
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
  name: 'duostrap-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupDuostrapCarouselNavigation04(def, behavior, 'next');
    return (r) => r.slot();
  },
});

export { carouselNext, carouselNext as duostrapCarouselNext };
export default carouselNext;
