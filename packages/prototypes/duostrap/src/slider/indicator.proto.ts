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
  name: 'duostrap-slider-indicator',
  setup(def) {
    const { orientation, direction } = asSliderIndicator();
    def.rule({
      when: () => true,
      style: tw(
        'absolute rounded-[4px] bg-[linear-gradient(#149bdf,#0480be)] shadow-[inset_0_-1px_0_rgb(0_0_0/15%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw('left-0 top-0 h-full w-[calc(var(--pui-display-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw('left-auto right-0 top-0 h-full w-[calc(var(--pui-display-percentage)*1%)]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('left-0 top-auto bottom-0 h-[calc(var(--pui-display-percentage)*1%)] w-full'),
    });
    return (r) => r.slot();
  },
});
