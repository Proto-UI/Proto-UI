import { definePrototype } from '@proto.ui/core/authoring';
import { asCarouselNext } from '@proto.ui/prototypes-base/carousel/next/proto';
import { setupLiquidGlassCarouselNavigation04 } from './navigation-04';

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
  name: 'liquid-glass-carousel-next',
  setup(def) {
    const behavior = asCarouselNext();
    setupLiquidGlassCarouselNavigation04(def, behavior, 'next');
    return (r) => r.slot();
  },
});

export { carouselNext, carouselNext as liquidGlassCarouselNext };
export default carouselNext;
