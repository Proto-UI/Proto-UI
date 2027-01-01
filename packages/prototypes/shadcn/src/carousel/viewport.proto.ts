import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asComposedCarouselViewport } from '@proto.ui/prototypes-base/carousel/viewport/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-carousel-viewport',
  setup(def) {
    // Base keeps the scroll engine, input and snap policy; only the native chrome changes.
    const { focusVisible } = asComposedCarouselViewport();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({ when: () => true, style: tw('min-w-0 min-h-0 overflow-hidden') });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none ring-2 ring-ring forced-colors-focus-outline'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
