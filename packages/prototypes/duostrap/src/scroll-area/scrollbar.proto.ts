import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asScrollAreaScrollbar } from '@proto.ui/prototypes-base/scroll-area/scrollbar/proto';

const scrollAreaScrollbar = definePrototype({
  name: 'duostrap-scroll-area-scrollbar',
  setup(def) {
    const { orientation } = asScrollAreaScrollbar();
    // This 12px composed track is a Proto extension, not a native scrollbar skin.
    // Its gray trough, recessed shadow, and 4px corners follow the pinned forms/button grammar.
    def.rule({
      when: () => true,
      style: tw(
        'absolute flex touch-none select-none p-px rounded-[4px] border border-[#ccc] bg-[#eee] shadow-[inset_0_1px_2px_rgb(0_0_0/10%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'top-0 right-0 w-[12px] h-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw(
        'bottom-0 left-0 h-[12px] w-[calc(100%_-_var(--proto-ui-scroll-track-end-inset,0px))] flex-col'
      ),
    });
    // The host owns end insets, thumb geometry, input leases and system fallback.
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default scrollAreaScrollbar;
