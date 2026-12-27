import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asMeterValue } from '@proto.ui/prototypes-base/meter/value/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-meter-value',
  setup(def) {
    const { valueText } = asMeterValue();
    const style = setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: () => true,
      style: tw('ms-auto tabular-nums text-muted-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(style) === 'lyra' || read.get(style) === 'mira' || read.get(style) === 'sera',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('leading-relaxed'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'lyra' && read.get(style) !== 'mira' && read.get(style) !== 'sera',
      style: tw('text-sm'),
    });
    return (r) => r.get(valueText);
  },
});

export default meterValue;
