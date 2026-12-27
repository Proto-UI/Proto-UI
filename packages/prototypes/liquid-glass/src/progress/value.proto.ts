import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressValue } from '@proto.ui/prototypes-base/progress/value/proto';

const progressValue = definePrototype({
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
  name: 'liquid-glass-progress-value',
  setup(def) {
    const { valueText } = asProgressValue();
    def.rule({
      when: () => true,
      style: tw('ms-auto font-sans text-sm font-medium tabular-nums text-muted-foreground'),
    });
    return (r) => r.get(valueText);
  },
});

export default progressValue;
