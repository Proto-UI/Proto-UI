import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderFieldThumb } from '@proto.ui/prototypes-base/slider/field-thumb/proto';

export default definePrototype({
  name: 'duostrap-slider-field-thumb',
  setup(def) {
    // The nearest Slider owns the value and the nearest Field owns validation.
    const { orientation, direction, disabled, readOnly, hovered, pressed, focusVisible, invalid } =
      asSliderFieldThumb();
    def.rule({
      when: () => true,
      style: tw(
        'absolute top-1/2 block w-[20px] h-[20px] rounded-[4px] border border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)] outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw('left-[calc(var(--pui-display-percentage)*1%)] -translate-x-1/2 -translate-y-1/2'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2 -translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] -translate-x-1/2 translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && !read.get(hovered),
      style: tw(
        'bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && read.get(hovered),
      style: tw(
        'bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) && read.get(pressed) && !read.get(hovered) && !read.get(focusVisible),
      style: tw(
        'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) =>
        !read.get(disabled) && read.get(pressed) && (read.get(hovered) || read.get(focusVisible)),
      style: tw(
        'bg-[#e6e6e6_none_0_-15px_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 shadow-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-offset-2 forced-colors-focus-outline'),
    });
    def.rule({
      when: (read) => read.get(disabled) || read.get(readOnly),
      style: tw('cursor-default'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(readOnly),
      style: tw('cursor-pointer'),
    });
    def.rule({ when: (read) => read.get(invalid), style: tw('border-destructive') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
