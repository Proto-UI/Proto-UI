import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderThumb } from '@proto.ui/prototypes-base/slider/thumb/proto';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-slider-thumb',
  setup(def) {
    const { orientation, direction, disabled, readOnly, hovered, pressed, focusVisible } =
      asSliderThumb();
    // Slider anatomy remains Base-owned; this is a passive 2.3.2-vocabulary extension.
    def.rule({
      when: () => true,
      style: tw(
        'absolute block w-[20px] h-[20px] rounded-[4px] border border-[rgb(0_0_0/10%)_rgb(0_0_0/10%)_#b3b3b3_rgb(0_0_0/10%)] outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw(
        'left-[calc(var(--pui-display-percentage)*1%)] top-1/2 -translate-x-1/2 -translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[calc(var(--pui-display-percentage)*1%)] top-1/2 translate-x-1/2 -translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-1/2 top-auto bottom-[calc(var(--pui-display-percentage)*1%)] -translate-x-1/2 translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('bg-[#e6e6e6_none_0_0_repeat-x] opacity-65 shadow-none'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw(
        'bg-[#e6e6e6_none_0_0_repeat-x] shadow-[inset_0_2px_4px_rgb(0_0_0/15%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && read.get(hovered),
      style: tw(
        'bg-[#e6e6e6_linear-gradient(#fff,#e6e6e6)_0_-15px_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed) && !read.get(hovered),
      style: tw(
        'bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)]'
      ),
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
    return (r) => r.slot();
  },
});
