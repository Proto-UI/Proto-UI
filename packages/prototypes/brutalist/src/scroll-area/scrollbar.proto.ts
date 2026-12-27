import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaScrollbar } from '@proto.ui/prototypes-base/scroll-area/scrollbar/proto';

export const BrutalistScrollAreaScrollbar = definePrototype({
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
  name: 'brutalist-scroll-area-scrollbar',
  setup(def) {
    // Keep Base scrollbar semantics via as-hook; size from props for reliable CSS tokens.
    const { orientationProp } = asScrollAreaScrollbar();
    def.rule({
      when: () => true,
      style: tw('flex select-none touch-none bg-lavender p-0.5'),
    });
    def.rule({
      when: (read) => read.get(orientationProp) === 'vertical',
      style: tw(
        'absolute right-0 top-0 h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] w-4 border-l-2 border-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(orientationProp) === 'horizontal',
      style: tw(
        'absolute bottom-0 left-0 h-4 w-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] border-t-2 border-foreground'
      ),
    });
    return (r) => [
      r.slot(),
      r.el(
        'span',
        {
          style:
            r.get(orientationProp) === 'horizontal'
              ? tw(
                  'pointer-events-none absolute left-[100%] top-[-2px] w-[var(--proto-ui-scroll-track-end-inset,0px)] h-[calc(100%_+_2px)] overflow-hidden'
                )
              : tw('hidden'),
        },
        [
          r.el('span', {
            style: tw('absolute inset-0 bg-lavender border-l-2 border-t-2 border-foreground'),
          }),
        ]
      ),
    ];
  },
});

export default BrutalistScrollAreaScrollbar;
