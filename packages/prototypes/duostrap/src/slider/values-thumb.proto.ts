import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesThumb } from '@proto.ui/prototypes-base/slider/values-thumb/proto';

export default definePrototype({
  name: 'duostrap-slider-values-thumb',
  setup(def) {
    const { orientation, direction, hovered, dragging, disabled, focusVisible } =
      asSliderValuesThumb();
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-[calc(var(--pui-percentage)*1%)] top-1/2 block size-[20px] -translate-x-1/2 -translate-y-1/2 rounded-[4px] border border-border bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] text-[#333] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] cursor-pointer outline-none select-none'
      ),
    });
    def.rule({
      when: (read) => read.get(hovered) && !read.get(disabled),
      style: tw('bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x]'),
    });
    def.rule({
      when: (read) => read.get(dragging) && !read.get(disabled),
      style: tw(
        'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 cursor-not-allowed shadow-none'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('left-1/2 top-auto bottom-[calc(var(--pui-percentage)*1%)] translate-y-1/2'),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl' && read.get(orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-percentage)*1%)] translate-x-1/2'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
