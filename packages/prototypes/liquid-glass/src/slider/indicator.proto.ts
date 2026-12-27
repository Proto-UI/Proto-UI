import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderIndicator } from '@proto.ui/prototypes-base/slider/indicator/proto';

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
  name: 'liquid-glass-slider-indicator',
  setup(def) {
    const { orientation, direction, disabled } = asSliderIndicator();
    def.rule({
      when: () => true,
      style: tw('absolute box-border rounded-full border border-transparent bg-primary'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw('left-[-18.5px] top-0 h-full w-[calc(var(--pui-display-percentage)*1%_+_18.5px)]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[-18.5px] top-0 h-full w-[calc(var(--pui-display-percentage)*1%_+_18.5px)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-0 top-auto bottom-[-18.5px] h-[calc(var(--pui-display-percentage)*1%_+_18.5px)] w-full'
      ),
    });
    def.rule({
      when: (read) => read.get(disabled),
      style: tw('opacity-50'),
    });
    return (r) => r.slot();
  },
});
