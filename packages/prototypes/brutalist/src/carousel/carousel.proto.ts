import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCarouselRoot } from '@proto.ui/prototypes-base/carousel/root/proto';
import { asComposedCarouselViewport } from '@proto.ui/prototypes-base/carousel/viewport/proto';
import { asCarouselSlide } from '@proto.ui/prototypes-base/carousel/slide/proto';
import { CAROUSEL_CONTEXT } from '@proto.ui/prototypes-base/carousel/previous/proto';
import { BRUTALIST_FOCUS_TOKENS } from '../style';

export type * from '@proto.ui/prototypes-base/carousel';

export const carouselRoot = definePrototype({
  name: 'brutalist-carousel-root',
  setup(def) {
    asCarouselRoot();
    def.rule({
      when: () => true,
      style: tw('relative min-w-0 max-w-full font-sans font-medium text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export { carouselRoot as brutalistCarouselRoot };
export default carouselRoot;

export const carouselViewport = definePrototype({
  name: 'brutalist-carousel-viewport',
  setup(def) {
    // Keep a single Base scroll owner and hide the platform chrome.
    const { focusVisible } = asComposedCarouselViewport();
    def.rule({
      when: () => true,
      style: tw(
        'relative min-w-0 min-h-0 max-w-full overflow-hidden rounded-base font-sans font-medium text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export { carouselViewport as brutalistCarouselViewport };

export const carouselSlide = definePrototype({
  name: 'brutalist-carousel-slide',
  setup(def) {
    asCarouselSlide();
    const context = def.context.consumeOptional(CAROUSEL_CONTEXT);
    const axis = def.derive<string>('brutalistCarouselSlideAxis', (read) => {
      const c = read.get(context);
      return c.kind === 'some' ? c.value.orientation : 'horizontal';
    });
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full shrink-0 grow-0 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (read) => read.get(axis) === 'horizontal',
      style: tw('px-2'),
    });
    def.rule({
      when: (read) => read.get(axis) === 'vertical',
      style: tw('py-2'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export { carouselSlide as brutalistCarouselSlide };
