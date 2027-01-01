import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCarouselRoot } from '@proto.ui/prototypes-base/carousel/root/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-carousel-root',
  setup(def) {
    asCarouselRoot();
    setupShadcnStyleScope04(def);
    // shadcn-ui/ui@3d98900e base/ui/carousel.tsx and new-york-v4:
    // the Carousel itself is not the bordered/padded Card in its examples.
    def.rule({ when: () => true, style: tw('relative min-w-0 max-w-full text-foreground') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
