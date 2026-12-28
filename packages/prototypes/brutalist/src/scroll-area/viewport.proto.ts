import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';

export const BrutalistScrollAreaViewport = definePrototype({
  name: 'brutalist-scroll-area-viewport',
  setup(def) {
    // P-BRUTALIST-SCROLL-AREA-VIEWPORT-BASE-INHERITANCE
    const { focusVisible } = setupScrollAreaViewport(def, 'composed');
    // Prefer concrete supported tokens over size-full, which is not in the current CSS closure.
    def.rule({
      when: () => true,
      style: tw('block h-full w-full overflow-auto rounded-none outline-none'),
    });

    // P-BRUTALIST-SCROLL-AREA-VIEWPORT-FOCUS-RING
    // Drawn inside the box. The shared Brutalist focus tokens draw outward, and
    // the Root clips them with overflow-hidden, so the ring never appears.
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-inset ring-offset-0 forced-colors-focus-outline'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default BrutalistScrollAreaViewport;
