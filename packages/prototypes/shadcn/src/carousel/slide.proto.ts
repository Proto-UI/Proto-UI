import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCarouselSlide } from '@proto.ui/prototypes-base/carousel/slide/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { setupCarouselAxisDirection04 } from './visual';

export default definePrototype({
  name: 'shadcn-carousel-slide',
  setup(def) {
    asCarouselSlide();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    const { axis } = setupCarouselAxisDirection04(def);
    def.rule({ when: () => true, style: tw('min-w-0 shrink-0 grow-0') });
    // The same gutter on both sides, so that the first Slide is not indented by 16 px.
    def.rule({ when: (read) => read.get(axis) === 'horizontal', style: tw('px-2') });
    def.rule({ when: (read) => read.get(axis) === 'vertical', style: tw('py-2') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
