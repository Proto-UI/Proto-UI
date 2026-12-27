import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterValue } from '@proto.ui/prototypes-base/meter/value/proto';

const meterValue = definePrototype({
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
  name: 'brutalist-meter-value',
  setup(def) {
    const { valueText } = asMeterValue();
    def.rule({
      when: () => true,
      style: tw('ms-auto font-sans text-sm font-medium tabular-nums text-muted-foreground'),
    });
    return (r) => r.get(valueText);
  },
});

export default meterValue;
