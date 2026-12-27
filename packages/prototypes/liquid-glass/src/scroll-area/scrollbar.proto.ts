import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaScrollbar } from '@proto.ui/prototypes-base/scroll-area/scrollbar/proto';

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
  name: 'liquid-glass-scroll-area-scrollbar',
  setup(def) {
    const { orientation } = asScrollAreaScrollbar();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'absolute flex touch-none select-none border-2 border-transparent transition-opacity'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('top-0 right-0 w-2.5 h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw(
        'bottom-0 left-0 h-2.5 w-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] flex-col'
      ),
    });
    // Host chrome owns pointer sessions, axis resolution and track-end insets;
    // it also hides these authored parts when system projection is selected.
    return (r) => r.slot();
  },
});

export default scrollAreaScrollbar;
