import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupCarouselNavigationPaint04 } from './visual';

const carouselNext = definePrototype({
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
  name: 'shadcn-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupCarouselNavigationPaint04(def, behavior, 'next');
    return (r) => r.slot();
  },
});

export { carouselNext, carouselNext as shadcnCarouselNext };
export default carouselNext;
