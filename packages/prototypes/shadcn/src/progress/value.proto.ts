import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asProgressValue } from '@proto.ui/prototypes-base/progress/value/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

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
  name: 'shadcn-progress-value',
  setup(def) {
    const { valueText } = asProgressValue();
    const style = setupShadcnStyleSelection04(def, 'luma');
    def.rule({
      when: () => true,
      style: tw('ms-auto tabular-nums text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'lyra' || read.get(style) === 'mira',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'lyra' && read.get(style) !== 'mira',
      style: tw('text-sm'),
    });
    return (r) => r.get(valueText);
  },
});

export default progressValue;
