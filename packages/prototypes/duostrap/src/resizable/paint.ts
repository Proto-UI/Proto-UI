import { defineHook, tw, type State } from '@proto.ui/core';

type ResizableHandlePaintState = {
  orientation: State<string>;
  disabled: State<boolean>;
  focusVisible: State<boolean>;
};

export const useResizableHandlePaint = defineHook<{}, {}, {}, ResizableHandlePaintState>({
  name: 'duostrap-resizable-handle-paint',
  setup(def, state) {
    def.feedback.style.use(
      tw(
        'relative flex shrink-0 items-center justify-center basis-[6px] border border-[#ccc] bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] text-muted-foreground outline-none select-none touch-none transition-[border,box-shadow]'
      )
    );
    def.rule({
      when: (w) =>
        w.all(w.state(state.orientation).eq('vertical'), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ew-resize')),
    });
    def.rule({
      when: (w) =>
        w.all(w.state(state.orientation).eq('horizontal'), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-ns-resize')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(
          tw(
            'z-10 border-[rgb(82_168_236/80%)] shadow-[inset_0_1px_1px_rgb(0_0_0/7.5%),0_0_8px_rgb(82_168_236/60%)] forced-colors-focus-outline'
          )
        ),
    });
    def.rule({
      when: (w) => w.state(state.disabled).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('bg-[#e6e6e6] opacity-65 cursor-not-allowed shadow-none')),
    });
  },
});
