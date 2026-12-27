import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderRoot } from '@proto.ui/prototypes-base/slider/root/proto';

export default definePrototype({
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
  name: 'brutalist-slider-root',
  setup(def) {
    const { orientation } = asSliderRoot();
    def.rule({
      when: () => true,
      style: tw('flex min-w-0 items-center gap-3 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('w-full flex-wrap'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('h-full w-auto flex-col flex-nowrap min-h-40'),
    });
    return (r) => r.slot();
  },
});
