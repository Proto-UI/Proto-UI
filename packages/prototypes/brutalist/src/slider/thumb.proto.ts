import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderThumb } from '@proto.ui/prototypes-base/slider/thumb/proto';
import { BRUTALIST_FOCUS_TOKENS, BRUTALIST_FLAT_MOTION_TOKENS } from '../style';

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
  name: 'brutalist-slider-thumb',
  setup(def) {
    const { orientation, direction, disabled, pressed, focusVisible } = asSliderThumb();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'absolute block size-6 rounded-base border-2 border-black outline-none select-none'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw(
        'top-1/2 left-[calc(var(--pui-display-percentage)*1%)] -translate-x-1/2 -translate-y-1/2'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'top-1/2 left-auto right-[calc(var(--pui-display-percentage)*1%)] translate-x-1/2 -translate-y-1/2'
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
      style: tw('bg-secondary-background opacity-50 shadow-none'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && read.get(pressed),
      style: tw('bg-primary shadow-none'),
    });
    def.rule({
      when: (read) => !read.get(disabled) && !read.get(pressed),
      style: tw('bg-secondary-background shadow-[2px_2px_0_0_#000]'),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('cursor-not-allowed'),
    });
    def.rule({
      when: (read) => !read.get(disabled),
      style: tw('cursor-pointer'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    return (r) => r.slot();
  },
});
