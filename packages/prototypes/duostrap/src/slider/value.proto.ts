import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValue } from '@proto.ui/prototypes-base/slider/value/proto';

export default definePrototype({
  rootSurface: {
    resolution: { kind: 'materialized' },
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
  name: 'duostrap-slider-value',
  setup(def) {
    const { valueText } = asSliderValue();
    def.rule({
      when: () => true,
      style: tw('text-[14px] leading-[20px] tabular-nums text-muted-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});
