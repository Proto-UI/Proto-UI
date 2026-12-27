import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressValue } from '@proto.ui/prototypes-base/progress/value/proto';

const progressValue = definePrototype({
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
  name: 'duostrap-progress-value',
  setup(def) {
    const { valueText } = asProgressValue();
    def.rule({
      when: () => true,
      style: tw('ms-auto text-[14px] leading-[20px] font-normal tabular-nums text-foreground'),
    });
    return (r) => r.el('div', {}, [r.get(valueText)]);
  },
});

export default progressValue;
