import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaScrollbar } from '@proto.ui/prototypes-base/scroll-area/scrollbar/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const SCROLLBAR_SURFACE_TOKENS = 'absolute flex touch-none p-px select-none transition-colors';

const scrollAreaScrollbar = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-scroll-area-scrollbar',
  setup(def) {
    const { orientation } = asScrollAreaScrollbar();
    setupShadcnStyleSelection04(def, 'new-york-v4');
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    def.rule({ when: () => true, style: tw(SCROLLBAR_SURFACE_TOKENS) });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] w-2.5 top-0 right-0 border-l border-transparent'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw(
        'w-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] h-2.5 flex-col bottom-0 left-0 border-t border-transparent'
      ),
    });
    // Track-end insets remain host-owned. Leave their intersection transparent
    // so the consumer's Root surface continues through it without a corner tile.
    return (r) => r.slot();
  },
});

export default scrollAreaScrollbar;
